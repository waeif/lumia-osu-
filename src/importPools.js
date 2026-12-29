/**
 * Dosyadan toplu havuz yükler: npm run havuz-yukle -- data/havuzlar/romai-1400-1500.json
 *
 * Havuzlar DISCORD_GUILD_ID sunucusuna eklenir; map'ler osu! API'den doğrulanır (havuz başına
 * tek istek, aralarında 1 sn). Aynı adlı havuz atlanır, betik tekrar çalıştırılabilir.
 * Bot açıkken de çalıştırılabilir. Anahtarlar yalnızca .env'den okunur, ekrana yazılmaz.
 */
import { readFile } from 'node:fs/promises';
import { ConfigError, loadConfig } from './config.js';
import { initDatabase } from './db/index.js';
import { SYSTEM_ACTOR } from './db/rankedTransactions.js';
import { createMapPoolService } from './services/mapPoolService.js';
import { createOsuApi } from './services/osuApi.js';
import { importPools, parseImportFile } from './services/poolImport.js';

const PAUSE_MS = 1000;
const file = process.argv[2];

let database;
try {
  if (!file) throw new Error('Dosya yolu eksik: npm run havuz-yukle -- <dosya.json>');
  const config = loadConfig();
  if (!config.discordGuildId) {
    throw new Error('DISCORD_GUILD_ID eksik: havuzların ekleneceği sunucu bu değerden okunur.');
  }
  const pools = parseImportFile(JSON.parse(await readFile(file, 'utf8')));

  database = initDatabase(config.databasePath);
  const osuApi = createOsuApi({
    clientId: config.osuClientId,
    clientSecret: config.osuClientSecret,
  });
  const poolService = createMapPoolService({ repos: database.repos, osuApi });
  const service = {
    add: poolService.add,
    exists: (guildId, name) => Boolean(database.repos.mapPools.findByName(guildId, name)),
  };

  console.log(`${pools.length} havuz yükleniyor (sunucu ${config.discordGuildId})…`);
  const summary = await importPools({
    pools,
    guildId: config.discordGuildId,
    actorId: SYSTEM_ACTOR,
    service,
    pause: () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS)),
    onResult: ({ pool, status, reason }) => {
      const icon = { eklendi: '✅', zaten_var: '↩️ ', atlandi: '⚠️ ' }[status];
      console.log(`${icon} ${pool.ad} (ELO ${pool.elo})${reason ? ` — ${reason}` : ''}`);
    },
  });
  console.log(
    `\nBitti: ${summary.eklendi} eklendi, ${summary.zaten_var} zaten vardı, ${summary.atlandi} atlandı.`,
  );
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else {
    console.error(`❌ Havuzlar yüklenemedi: ${error.what ?? error.message}`);
    if (database) console.error('Yarıda kaldıysa tekrar çalıştır; eklenmiş havuzlar atlanır.');
  }
  process.exitCode = 1;
} finally {
  database?.close();
}
