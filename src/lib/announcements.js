/**
 * Turnuva duyuru mesajı: kanaldaki embed + ⚔️ Katıl / 🚪 Ayrıl butonları. Mesaj her zaman
 * turnuvanın güncel durumundan ve katılımcı sayısından yeniden üretilir; katılma, ayrılma,
 * hesap kaldırma ve durum değişikliklerinde aynı fonksiyonlarla güncellenir.
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { EMOJI } from './constants.js';
import { tournamentAnnouncementEmbed } from './embeds.js';
import { logger } from './logger.js';

const NO_MENTIONS = Object.freeze({ parse: [] });

/**
 * Duyuru butonlarının customId'leri: `turnuva:katil:<id>`, `turnuva:ayril:<id>`.
 * Kimlik yalnızca hangi turnuva olduğunu söyler; yetki ve kayıt her basışta yeniden kontrol edilir.
 * @param {'katil' | 'ayril'} action
 * @param {number} tournamentId
 */
export const announcementButtonId = (action, tournamentId) => `turnuva:${action}:${tournamentId}`;

/**
 * Duyuru mesajının tamamı: embed + ⚔️ Katıl / 🚪 Ayrıl. Turnuvanın durumundan ve katılımcı
 * sayısından üretilir; katılım değişince aynı fonksiyonla mesaj güncellenir.
 * - Katıl: yalnızca kayıt açıkken ve kontenjan dolu değilken etkin.
 * - Ayrıl: yalnızca kayıt açıkken etkin.
 * Kullanılamayan buton gizlenmez, devre dışı gösterilir.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {number} participantCount
 */
export function buildAnnouncement(tournament, participantCount) {
  const open = tournament.status === 'kayit_acik';
  const full = participantCount >= tournament.maxParticipants;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(announcementButtonId('katil', tournament.id))
      .setStyle(ButtonStyle.Primary)
      .setEmoji(EMOJI.match)
      .setLabel(open && full ? 'Kontenjan dolu' : 'Katıl')
      .setDisabled(!open || full),
    new ButtonBuilder()
      .setCustomId(announcementButtonId('ayril', tournament.id))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🚪')
      .setLabel('Ayrıl')
      .setDisabled(!open),
  );
  return {
    embeds: [tournamentAnnouncementEmbed(tournament, participantCount)],
    components: [row],
    allowedMentions: NO_MENTIONS,
  };
}

/**
 * Duyuru mesajını güncel katılımcı sayısı ve buton durumlarıyla yeniden çizer.
 * Başarısız olursa (mesaj silinmiş, kanala erişim yok) katılım geçerli kalır; yalnızca günlüğe yazılır.
 * @param {import('discord.js').RepliableInteraction} interaction
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {number} participantCount
 */
export async function refreshAnnouncement(interaction, tournament, participantCount) {
  const { announcementChannelId: channelId, announcementMessageId: messageId } = tournament;
  if (!channelId || !messageId) return;
  const payload = buildAnnouncement(tournament, participantCount);
  try {
    // Butona duyurunun üstünden basıldıysa mesaj elimizde; yoksa kanaldan bulunur.
    if (interaction.message?.id === messageId) {
      await interaction.message.edit(payload);
    } else {
      const channel = await interaction.client.channels.fetch(channelId);
      await channel.messages.edit(messageId, payload);
    }
  } catch (error) {
    logger.warn(
      { err: error, guildId: tournament.guildId, tournamentId: tournament.id },
      'Turnuva duyurusu güncellenemedi',
    );
  }
}
