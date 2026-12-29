/**
 * Ortam değişkenlerini okur ve doğrular. Eksik veya hatalı değer varsa bot hiç
 * açılmadan, hepsini tek seferde listeleyen anlaşılır bir hata verir.
 * Hata mesajına değişkenlerin DEĞERLERİ asla yazılmaz, yalnızca adları yazılır.
 */

/** Discord kimlikleri (snowflake) 17–20 haneli sayıdır. */
const SNOWFLAKE = /^\d{17,20}$/;

const DEFAULT_DATABASE_PATH = './data/lumia.db';

/** Aynı anda açık tutulacak osu! lobisi sayısı (normal hesaplar sınırlı lobi açabilir). */
export const DEFAULT_MAX_LOBBIES = 4;
export const MAX_LOBBIES_LIMIT = 20;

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
 * @property {{ username: string, password: string, maxLobbies: number } | null} osuIrc osu! IRC
 *   (Bancho) bot hesabı. İki değişken de boşsa null: lobi kapalı, maçlar `/mac sonuc` yoluna düşer.
 * @property {boolean} tournamentsEnabled Turnuva komutları (`/turnuva`, `/eslesmeler`, `/sonuc`)
 *   açık mı. Varsayılan kapalı (21.12.2026 kararı: herkes `/eslestir` ile sıraya girer).
 */

/** Turnuva komutlarını açan özellik adı (komut dosyalarındaki `feature` ile aynı). */
export const TOURNAMENT_FEATURE = 'turnuva';

/**
 * Açılan özellik listesi: komut yükleyiciye verilir (`loadCommands`).
 * @param {Pick<Config, 'tournamentsEnabled'>} config
 * @returns {string[]}
 */
export function enabledFeatures(config) {
  return config.tournamentsEnabled ? [TOURNAMENT_FEATURE] : [];
}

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

  // Yalnızca "true"/"false" kabul edilir: yazım hatası (ör. "evet") sessizce kapalı sayılmaz.
  const tournamentsRaw = read('TOURNAMENTS_ENABLED')?.toLowerCase() ?? 'false';
  if (tournamentsRaw !== 'true' && tournamentsRaw !== 'false') {
    problems.push('TOURNAMENTS_ENABLED yalnızca "true" veya "false" olabilir (boş = false).');
  }

  // osu! IRC (Faz 8) isteğe bağlı; yalnızca biri doluysa yarım yapılandırma hatadır.
  // Şifrenin değeri hiçbir mesaja yazılmaz.
  const ircUsername = read('OSU_IRC_USERNAME');
  const ircPassword = read('OSU_IRC_PASSWORD');
  if (ircUsername && !ircPassword) {
    problems.push(
      'OSU_IRC_PASSWORD eksik (osu.ppy.sh/home/account/edit → Legacy API → IRC şifresi). Lobiyi kapatmak için OSU_IRC_USERNAME da boş bırakılmalı.',
    );
  } else if (ircPassword && !ircUsername) {
    problems.push('OSU_IRC_USERNAME eksik (bot osu! hesabının kullanıcı adı).');
  } else if (ircUsername && !/^[A-Za-z0-9 _\-[\]]{2,32}$/.test(ircUsername)) {
    problems.push('OSU_IRC_USERNAME geçerli bir osu! kullanıcı adı değil.');
  }
  const maxLobbiesRaw = read('OSU_IRC_MAX_LOBBIES') ?? String(DEFAULT_MAX_LOBBIES);
  const maxLobbies = /^\d{1,2}$/.test(maxLobbiesRaw) ? Number(maxLobbiesRaw) : NaN;
  if (!(maxLobbies >= 1 && maxLobbies <= MAX_LOBBIES_LIMIT)) {
    problems.push(
      `OSU_IRC_MAX_LOBBIES 1–${MAX_LOBBIES_LIMIT} arası bir tam sayı olmalı (boş = ${DEFAULT_MAX_LOBBIES}).`,
    );
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return Object.freeze({
    discordToken,
    discordClientId,
    discordGuildId,
    osuClientId,
    osuClientSecret,
    databasePath: read('DATABASE_PATH') ?? DEFAULT_DATABASE_PATH,
    osuIrc:
      ircUsername && ircPassword
        ? Object.freeze({ username: ircUsername, password: ircPassword, maxLobbies })
        : null,
    tournamentsEnabled: tournamentsRaw === 'true',
  });
}
