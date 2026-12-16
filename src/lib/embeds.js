import { EmbedBuilder } from 'discord.js';
import { APP_NAME, COLORS, EMOJI } from './constants.js';

/** Tasarım kuralları ve Discord sınırları. */
export const LIMITS = Object.freeze({
  title: 60, // Lumia kuralı: başlık ≤ 60 karakter
  description: 4096, // Discord sınırı
  fields: 25, // Discord sınırı
  total: 6000, // Discord sınırı (başlık + açıklama + alanlar + altbilgi)
});

/**
 * Metni en fazla `max` karaktere kısaltır; kısaltılırsa sonuna "…" koyar.
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
export function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/**
 * Tüm Lumia embed'lerinin ortak temeli: renk, kısa başlık, altbilgi ve zaman damgası.
 * Sınır aşımı bir programlama hatasıdır; sessizce kırpılmaz, hata fırlatılır.
 * @param {object} options
 * @param {number} options.color COLORS içinden bir renk
 * @param {string} options.title
 * @param {string} [options.description]
 * @param {{ name: string, value: string, inline?: boolean }[]} [options.fields]
 * @param {string} [options.tournamentName] Varsa altbilgi "Lumia • <ad>" olur
 * @returns {EmbedBuilder}
 */
export function createEmbed({ color, title, description, fields = [], tournamentName }) {
  if (fields.length > LIMITS.fields) {
    throw new Error(`Embed en fazla ${LIMITS.fields} alan içerebilir (${fields.length} verildi).`);
  }

  const footer = tournamentName ? `${APP_NAME} • ${tournamentName}` : APP_NAME;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(truncate(title, LIMITS.title))
    .setFooter({ text: footer })
    .setTimestamp();

  if (description) embed.setDescription(truncate(description, LIMITS.description));
  if (fields.length > 0) embed.addFields(fields);

  if (embedLength(embed) > LIMITS.total) {
    throw new Error(`Embed toplam ${LIMITS.total} karakteri aşıyor.`);
  }
  return embed;
}

/**
 * Discord'un saydığı toplam karakter sayısı.
 * @param {EmbedBuilder} embed
 * @returns {number}
 */
function embedLength(embed) {
  const { title = '', description = '', fields = [], footer } = embed.data;
  const fieldsLength = fields.reduce((sum, f) => sum + f.name.length + f.value.length, 0);
  return title.length + description.length + fieldsLength + (footer?.text.length ?? 0);
}

/**
 * Bilgi mesajı (mor).
 * @param {string} title
 * @param {string} [description]
 * @param {Omit<Parameters<typeof createEmbed>[0], 'color' | 'title' | 'description'>} [extra]
 */
export function infoEmbed(title, description, extra = {}) {
  return createEmbed({ color: COLORS.info, title, description, ...extra });
}

/**
 * Başarı mesajı (yeşil): katıldın, bağlandı, onaylandı.
 * @param {string} title
 * @param {string} [description]
 * @param {Omit<Parameters<typeof createEmbed>[0], 'color' | 'title' | 'description'>} [extra]
 */
export function successEmbed(title, description, extra = {}) {
  return createEmbed({
    color: COLORS.success,
    title: `${EMOJI.success} ${title}`,
    description,
    ...extra,
  });
}

/**
 * Uyarı mesajı (turuncu): onay soruları, itiraz.
 * @param {string} title
 * @param {string} [description]
 * @param {Omit<Parameters<typeof createEmbed>[0], 'color' | 'title' | 'description'>} [extra]
 */
export function warningEmbed(title, description, extra = {}) {
  return createEmbed({
    color: COLORS.warning,
    title: `${EMOJI.warning} ${title}`,
    description,
    ...extra,
  });
}

/**
 * Hata mesajı (kırmızı). "Ne oldu + ne yapmalısın" biçimi zorunludur.
 * @param {string} what Ne oldu
 * @param {string} next Kullanıcı ne yapmalı
 * @param {Omit<Parameters<typeof createEmbed>[0], 'color' | 'title' | 'description'>} [extra]
 */
export function errorEmbed(what, next, extra = {}) {
  if (!what || !next) {
    throw new Error('errorEmbed için "ne oldu" ve "ne yapmalısın" metinlerinin ikisi de gerekli.');
  }
  return createEmbed({
    color: COLORS.error,
    title: `${EMOJI.error} İşlem tamamlanamadı`,
    description: `${what}\n→ ${next}`,
    ...extra,
  });
}
