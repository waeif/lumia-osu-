/**
 * Komut bekleme süreleri: aynı kişi aynı komutu art arda çalıştıramaz (spam önleme).
 * Süre kişi + komut (varsa alt komut) bazlıdır; bir kişinin beklemesi başkasını etkilemez.
 * Bellekte tutulur, bot yeniden başlayınca sıfırlanır.
 */
import { UserError } from './errors.js';

/** Tabloda olmayan komutlar için kısa bekleme (çift tıklama ve hızlı tekrar). */
export const DEFAULT_COOLDOWN_MS = 2_000;

/**
 * Daha uzun beklemesi olan komutlar: osu! API'yi çağıranlar, kanala herkese açık mesaj atanlar ve
 * başkasını etiketleyenler. `/hesap dogrula`nın ayrıca kendi deneme sınırı vardır (accountService).
 */
export const COMMAND_COOLDOWNS_MS = Object.freeze({
  eslestir: 5_000,
  'hesap bagla': 15_000,
  'havuz ekle': 10_000,
  'mac iptal': 30_000,
  profil: 5_000,
  siralama: 5_000,
  'sonuc bildir': 5_000,
  'turnuva olustur': 10_000,
});

/** Bu kadar kayıt birikince süresi dolanlar silinir (bellek büyümesin). */
const SWEEP_SIZE = 1_000;

/**
 * Bekleme süresi anahtarı: `eslestir` veya alt komutluysa `hesap bagla`.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @returns {string}
 */
export function cooldownKey(interaction) {
  const sub = interaction.options?.getSubcommand?.(false);
  return sub ? `${interaction.commandName} ${sub}` : interaction.commandName;
}

/**
 * @param {{ now?: () => number }} [options]
 */
export function createCooldowns({ now = Date.now } = {}) {
  /** @type {Map<string, number>} `kişi:komut` → beklemenin bittiği an (ms) */
  const until = new Map();

  return {
    /**
     * Komutu kullanır: süre dolduysa yeni bekleme başlatır, dolmadıysa hata verir.
     * Reddedilen deneme süreyi uzatmaz.
     * @param {string} userId
     * @param {string} key `cooldownKey`
     * @throws {UserError} Bekleme süresi dolmadıysa
     */
    consume(userId, key) {
      const at = now();
      const id = `${userId}:${key}`;
      const left = (until.get(id) ?? 0) - at;
      if (left > 0) {
        throw new UserError(
          `\`/${key}\` komutunu çok hızlı kullanıyorsun.`,
          `${Math.ceil(left / 1000)} saniye sonra tekrar dene.`,
        );
      }
      if (until.size >= SWEEP_SIZE) {
        for (const [other, end] of until) if (end <= at) until.delete(other);
      }
      until.set(id, at + (COMMAND_COOLDOWNS_MS[key] ?? DEFAULT_COOLDOWN_MS));
    },

    /** Bellekteki kayıt sayısı. */
    get size() {
      return until.size;
    },
  };
}
