/**
 * Lumia giriş noktası: ortam değişkenlerini doğrular, veritabanını açar, komutları yükler,
 * Discord'a bağlanır.
 * Çalıştırma: npm start  (node --env-file=.env src/index.js)
 */
import { Client, Events, GatewayIntentBits } from 'discord.js';
import { ConfigError, enabledFeatures, loadConfig } from './config.js';
import { initDatabase } from './db/index.js';
import { handleAutocomplete } from './interactions/autocompleteHandler.js';
import { handleButton } from './interactions/buttonHandler.js';
import { handleCommand } from './interactions/commandHandler.js';
import { handleModal } from './interactions/modalHandler.js';
import { COMMANDS_DIR, loadCommands } from './lib/commandLoader.js';
import { logger } from './lib/logger.js';
import {
  createCancelAnnouncer,
  createLobbyPublisher,
  createMatchAnnouncer,
} from './lib/matchAnnouncer.js';
import { createBanchoTransport } from './services/banchoTransport.js';
import { createLobbyManager } from './services/lobbyManager.js';
import { createAccountService } from './services/accountService.js';
import { createMapPoolService } from './services/mapPoolService.js';
import { createMatchResultService } from './services/matchResultService.js';
import { createOsuApi } from './services/osuApi.js';
import { createOsuIrc } from './services/osuIrc.js';
import { createProfileService } from './services/profileService.js';
import { createQueueService } from './services/queueService.js';
import { createRankedMatchService } from './services/rankedMatchService.js';
import { createTournamentService } from './services/tournamentService.js';

let config;
try {
  config = loadConfig();
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

// Veritabanı: dosya yoksa oluşturulur, bekleyen migration'lar uygulanır.
// Açılamazsa bot Discord'a hiç bağlanmaz (veri kaydedemeyen bot yanlış "başarılı" yanıtlar verirdi).
let database;
try {
  database = initDatabase(config.databasePath);
} catch (error) {
  logger.fatal({ err: error, databasePath: config.databasePath }, 'Veritabanı açılamadı');
  console.error(
    `Veritabanı açılamadı (${config.databasePath}). DATABASE_PATH değerini ve klasörün yazma iznini kontrol et.`,
  );
  process.exit(1);
}
if (database.applied.length > 0) {
  logger.info({ migrations: database.applied }, 'Veritabanı şeması güncellendi');
}

// osu! API: token ilk istekte alınır ve bellekte tutulur.
const osuApi = createOsuApi({
  clientId: config.osuClientId,
  clientSecret: config.osuClientSecret,
});

// osu! IRC (Faz 8): maçlar lobide oynanır ve sonuç oradan okunur (Faz 9). Yapılandırılmamışsa veya
// bağlanamazsa bot çalışır ama /eslestir maç kurmaz. Şifre yalnızca istemciye verilir, loglanmaz.
const osuIrc = config.osuIrc
  ? createOsuIrc({ username: config.osuIrc.username, password: config.osuIrc.password })
  : null;
if (!osuIrc) logger.warn('osu! IRC yapılandırılmadı: lobi kapalı, /eslestir maç kurmayacak');

// Eşleştirme kuyruğu bellekte tutulur; bot yeniden başlarsa boşalır. Duyuru, Discord istemcisi
// hazır olduktan sonra (tarama ClientReady'de başlar) gönderilir.
const queue = createQueueService({
  repos: database.repos,
  onMatch: async (event) => {
    await announceMatch(event);
    // Lobi, duyuru mesajı yazıldıktan sonra açılır (canlı mesaj o mesajı düzenler).
    lobbies?.enqueue(event);
  },
});

const ranked = createRankedMatchService({ repos: database.repos });

// osu! lobileri (Faz 8–9): IRC yoksa null (eşleştirme kapalı).
const lobbies = osuIrc
  ? createLobbyManager({
      repos: database.repos,
      ranked,
      transport: createBanchoTransport({ irc: osuIrc }),
      maxLobbies: config.osuIrc.maxLobbies,
      publish: (guildId, matchId, view) => publishLobby(guildId, matchId, view),
    })
  : null;

// Kapalı özelliklerin komutları (varsayılan: turnuva) yüklenmez.
const commands = await loadCommands(COMMANDS_DIR, { enabledFeatures: enabledFeatures(config) });

/** @type {import('./lib/commandLoader.js').CommandContext} */
const commandContext = Object.freeze({
  repos: database.repos,
  osuApi,
  account: createAccountService({ repos: database.repos, osuApi }),
  profiles: createProfileService({ repos: database.repos, osuApi }),
  tournaments: createTournamentService({ repos: database.repos, osuApi }),
  results: createMatchResultService({ repos: database.repos }),
  ranked,
  queue,
  pools: createMapPoolService({ repos: database.repos, osuApi }),
  lobbies,
  commands,
});

const client = new Client({
  // Yalnızca gerekli intent: slash komutları için Guilds yeterli.
  intents: [GatewayIntentBits.Guilds],
  // Güvenli varsayılan: bot hiçbir mesajda @everyone/@here/rol/kişi bahsetmesini tetiklemez.
  allowedMentions: { parse: [] },
});

const announceMatch = createMatchAnnouncer({ client, repos: database.repos });
const announceCancel = createCancelAnnouncer({ client });
const publishLobby = createLobbyPublisher({ client, repos: database.repos });

/** 24 saatte sonuçlanmayan maçlar bu aralıkla taranıp iptal edilir (ELO değişmez). */
const EXPIRY_SCAN_MS = 10 * 60_000;
/** @type {ReturnType<typeof setInterval> | null} */
let expiryTimer = null;
async function expireStaleMatches() {
  try {
    for (const match of ranked.expireStale()) {
      logger.info({ guildId: match.guildId, matchId: match.id }, 'Maç zaman aşımıyla iptal edildi');
      lobbies?.matchEnded(match.guildId, match.id);
      await announceCancel(match);
    }
  } catch (error) {
    logger.error({ err: error }, 'Zaman aşımı taraması başarısız');
  }
}

async function cancelInterruptedMatches() {
  try {
    for (const match of ranked.cancelInterrupted()) {
      logger.info({ guildId: match.guildId, matchId: match.id }, 'Yarım kalan maç iptal edildi');
      await announceCancel(match);
    }
  } catch (error) {
    logger.error({ err: error }, 'Yarım kalan maçlar iptal edilemedi');
  }
}

client.once(Events.ClientReady, (readyClient) => {
  logger.info(
    { bot: readyClient.user.tag, guilds: readyClient.guilds.cache.size, commands: commands.size },
    'Lumia çevrimiçi',
  );
  // Önceki çalışmadan kalan maçların lobileri artık yok: iptal edilir (ELO değişmez).
  void cancelInterruptedMatches();
  queue.start();
  // İlk bağlantıda, önceki çalışmadan açık kalmış lobiler kapatılır.
  let leftoversClosed = false;
  osuIrc?.on('ready', () => {
    if (leftoversClosed) return;
    leftoversClosed = true;
    lobbies?.closeLeftovers();
  });
  osuIrc?.start();
  void expireStaleMatches();
  expiryTimer = setInterval(() => void expireStaleMatches(), EXPIRY_SCAN_MS);
  expiryTimer.unref?.();
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand()) {
    await handleCommand(interaction, commands, commandContext);
  } else if (interaction.isButton()) {
    await handleButton(interaction, commands, commandContext);
  } else if (interaction.isModalSubmit()) {
    await handleModal(interaction, commands, commandContext);
  } else if (interaction.isAutocomplete()) {
    await handleAutocomplete(interaction, commands, commandContext);
  }
  // Seçim menüleri gerekirse sonraki görevlerde eklenecek.
});

client.on(Events.Error, (error) => logger.error({ err: error }, 'Discord istemci hatası'));

// Yakalanmamış bir hata botu çökertmesin; günlüğe yazılsın.
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Yakalanmamış Promise hatası');
});

/** Ctrl+C veya sunucu kapatma sinyalinde bağlantıyı düzgün kapat. */
async function shutdown(signal) {
  logger.info({ signal }, 'Lumia kapanıyor');
  queue.stop();
  if (expiryTimer) clearInterval(expiryTimer);
  // Açık lobilere `!mp close` gider; komutların osu!'ya ulaşması için kısa süre beklenir.
  if (lobbies?.stop() > 0) await new Promise((resolve) => setTimeout(resolve, 2000));
  osuIrc?.stop();
  await client.destroy();
  // Bekleyen yazmalar tamamlanır, WAL dosyası ana dosyaya işlenir.
  database.close();
  process.exit(0);
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

try {
  await client.login(config.discordToken);
} catch (error) {
  if (error.code === 'TokenInvalid') {
    console.error(
      'DISCORD_TOKEN geçersiz. Developer Portal → Bot → Reset Token ile yenisini al ve .env dosyasına yaz.',
    );
  } else {
    logger.fatal({ err: error }, 'Discord bağlantısı kurulamadı');
  }
  database.close();
  process.exit(1);
}
