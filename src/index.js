/**
 * Lumia giriş noktası: ortam değişkenlerini doğrular, komutları yükler, Discord'a bağlanır.
 * Çalıştırma: npm start  (node --env-file=.env src/index.js)
 */
import { Client, Events, GatewayIntentBits } from 'discord.js';
import { ConfigError, loadConfig } from './config.js';
import { handleCommand } from './interactions/commandHandler.js';
import { loadCommands } from './lib/commandLoader.js';
import { logger } from './lib/logger.js';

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

const commands = await loadCommands();

const client = new Client({
  // Yalnızca gerekli intent: slash komutları için Guilds yeterli.
  intents: [GatewayIntentBits.Guilds],
  // Güvenli varsayılan: bot hiçbir mesajda @everyone/@here/rol/kişi bahsetmesini tetiklemez.
  allowedMentions: { parse: [] },
});

client.once(Events.ClientReady, (readyClient) => {
  logger.info(
    { bot: readyClient.user.tag, guilds: readyClient.guilds.cache.size, commands: commands.size },
    'Lumia çevrimiçi',
  );
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand()) {
    await handleCommand(interaction, commands);
  }
  // Buton, menü, modal ve otomatik tamamlama sonraki fazlarda eklenecek.
});

client.on(Events.Error, (error) => logger.error({ err: error }, 'Discord istemci hatası'));

// Yakalanmamış bir hata botu çökertmesin; günlüğe yazılsın.
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Yakalanmamış Promise hatası');
});

/** Ctrl+C veya sunucu kapatma sinyalinde bağlantıyı düzgün kapat. */
async function shutdown(signal) {
  logger.info({ signal }, 'Lumia kapanıyor');
  await client.destroy();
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
  process.exit(1);
}
