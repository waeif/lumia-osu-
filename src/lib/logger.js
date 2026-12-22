import pino from 'pino';

/**
 * Günlüğe asla yazılmaması gereken alanlar. Bu adlarla gelen değerler
 * "[GİZLİ]" olarak maskelenir (iç içe nesnelerde de, bir seviye derine kadar).
 */
const SECRET_KEYS = [
  'token',
  'discordToken',
  'accessToken',
  'access_token',
  'client_secret',
  'clientSecret',
  'osuClientSecret',
  'password',
  'authorization',
  'DISCORD_TOKEN',
  'OSU_CLIENT_SECRET',
  'ircPassword',
  'OSU_IRC_PASSWORD',
];

export const REDACT_PATHS = [
  ...SECRET_KEYS,
  ...SECRET_KEYS.map((key) => `*.${key}`),
  'headers.authorization',
  '*.headers.authorization',
];

/**
 * Yeni bir pino logger oluşturur. Testlerde çıktıyı yakalamak için `destination` verilebilir.
 * @param {import('pino').DestinationStream} [destination]
 * @returns {import('pino').Logger}
 */
export function createLogger(destination) {
  return pino(
    {
      level: 'info',
      base: { app: 'lumia' },
      redact: { paths: REDACT_PATHS, censor: '[GİZLİ]' },
    },
    destination,
  );
}

/** Uygulama genelinde kullanılan logger. */
export const logger = createLogger();
