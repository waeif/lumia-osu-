/**
 * Ortam değişkenlerini okur ve doğrular. Eksik veya hatalı değer varsa bot hiç
 * açılmadan, hepsini tek seferde listeleyen anlaşılır bir hata verir.
 * Hata mesajına değişkenlerin DEĞERLERİ asla yazılmaz, yalnızca adları yazılır.
 */

/** Discord kimlikleri (snowflake) 17–20 haneli sayıdır. */
const SNOWFLAKE = /^\d{17,20}$/;

const DEFAULT_DATABASE_PATH = './data/lumia.db';

export class ConfigError extends Error {
  /** @param {string[]} problems */
  constructor(problems) {
    super(
      [
        'Ortam değişkenleri eksik veya hatalı:',
        ...problems.map((p) => `  - ${p}`),
        '',
        '.env dosyasını kontrol et (örnek için .env.example dosyasına bak).',
      ].join('\n'),
    );
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

/**
 * @typedef {object} Config
 * @property {string} discordToken
 * @property {string} discordClientId
 * @property {string | null} discordGuildId Geliştirme sunucusu (yoksa null)
 * @property {string} osuClientId osu! OAuth uygulama ID'si (rakam)
 * @property {string} osuClientSecret osu! OAuth uygulama gizli anahtarı
 * @property {string} databasePath
 */

/**
 * @param {Record<string, string | undefined>} [env] Varsayılan: process.env
 * @returns {Readonly<Config>}
 * @throws {ConfigError}
 */
export function loadConfig(env = process.env) {
  /** Boş veya yalnızca boşluk olan değerler "yok" sayılır. */
  const read = (name) => {
    const value = env[name]?.trim();
    return value ? value : null;
  };

  const problems = [];

  const discordToken = read('DISCORD_TOKEN');
  if (!discordToken) problems.push('DISCORD_TOKEN eksik (Developer Portal → Bot → Reset Token).');

  const discordClientId = read('DISCORD_CLIENT_ID');
  if (!discordClientId) {
    problems.push(
      'DISCORD_CLIENT_ID eksik (Developer Portal → General Information → Application ID).',
    );
  } else if (!SNOWFLAKE.test(discordClientId)) {
    problems.push('DISCORD_CLIENT_ID yalnızca rakamlardan oluşmalı (17–20 hane).');
  }

  const discordGuildId = read('DISCORD_GUILD_ID');
  if (discordGuildId && !SNOWFLAKE.test(discordGuildId)) {
    problems.push('DISCORD_GUILD_ID yalnızca rakamlardan oluşmalı (17–20 hane).');
  }

  const osuClientId = read('OSU_CLIENT_ID');
  if (!osuClientId) {
    problems.push('OSU_CLIENT_ID eksik (osu.ppy.sh → Ayarlar → OAuth → Yeni OAuth Uygulaması).');
  } else if (!/^\d{1,10}$/.test(osuClientId)) {
    problems.push('OSU_CLIENT_ID yalnızca rakamlardan oluşmalı.');
  }

  const osuClientSecret = read('OSU_CLIENT_SECRET');
  if (!osuClientSecret) {
    problems.push('OSU_CLIENT_SECRET eksik (osu.ppy.sh → Ayarlar → OAuth → uygulaman → Düzenle).');
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return Object.freeze({
    discordToken,
    discordClientId,
    discordGuildId,
    osuClientId,
    osuClientSecret,
    databasePath: read('DATABASE_PATH') ?? DEFAULT_DATABASE_PATH,
  });
}
