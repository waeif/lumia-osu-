/**
 * Sayfalı listeler için ◀️ Önceki / ▶️ Sonraki satırı (gezinme: Secondary). Kullanılamayan buton
 * gizlenmez, devre dışı gösterilir.
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

/**
 * @param {(page: number) => string} idFor Sayfa numarasından customId üretir
 * @param {number} page Şu anki sayfa
 * @param {number} pageCount Toplam sayfa
 * @returns {ActionRowBuilder<ButtonBuilder>}
 */
export function pageButtons(idFor, page, pageCount) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(idFor(Math.max(1, page - 1)))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('◀️')
      .setLabel('Önceki')
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(idFor(page + 1))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('▶️')
      .setLabel('Sonraki')
      .setDisabled(page >= pageCount),
  );
}

/**
 * Sayfa butonu kimliğindeki "<anahtar>-<sayfa>" değerini çözer (güvenilmez girdi).
 * @param {string | null} raw
 * @param {RegExp} keyPattern Anahtarın izinli biçimi (ör. /^(1v1|2v2)$/)
 * @returns {{ key: string, page: number } | null}
 */
export function parsePageId(raw, keyPattern) {
  const match = /^(.+)-(\d{1,4})$/.exec(raw ?? '');
  if (!match || !keyPattern.test(match[1])) return null;
  const page = Number(match[2]);
  return page >= 1 ? { key: match[1], page } : null;
}
