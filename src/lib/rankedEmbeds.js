/**
 * Eşleştirme kuyruğu ve eşleştirme maçı embed'leri (Faz 7). Hepsi `embeds.js` içindeki ortak
 * `createEmbed` ve palet ile üretilir; mod her başlıkta rozetle (⚔️ 1v1 / 👥 2v2) yazılır.
 */
import { escapeMarkdown } from 'discord.js';
import { BASE_RANGE, MAX_RANGE, RANGE_STEP, RANGE_STEP_MS } from '../services/matchmaking.js';
import { COLORS, EMOJI, MODE_BADGES } from './constants.js';
import { createEmbed } from './embeds.js';

/** Discord zaman damgası: kullanıcının saatine göre, canlı güncellenen "2 dakika önce". */
const relativeTime = (ms) => `<t:${Math.floor(ms / 1000)}:R>`;

/** Aralığın nasıl genişlediğini anlatan sabit not. */
export const RANGE_NOTE = `Aralık ±${BASE_RANGE} ile başlar, her ${RANGE_STEP_MS / 1000} sn beklemede +${RANGE_STEP} genişler (en fazla ±${MAX_RANGE}).`;

/**
 * Kuyruk durumu (yalnızca kişi görür): mod, ELO, aralık, bekleyen sayısı, bekleme süresi.
 * @param {import('../services/queueService.js').QueueStatus} status
 * @param {{ joined?: boolean }} [options] joined: az önce girdi (başlık değişir)
 */
export function queueStatusEmbed(status, { joined = false } = {}) {
  const { entry, range, waitingCount } = status;
  const others = waitingCount - 1;
  return createEmbed({
    color: COLORS.info,
    title: `${EMOJI.queue} ${joined ? 'Kuyruğa girdin' : 'Kuyruktasın'} · ${MODE_BADGES[entry.mode]}`,
    description: [
      `Kuyruğa girdin: ${relativeTime(entry.joinedAt)}. ELO'su yakın ${entry.mode === '2v2' ? 'oyuncular' : 'bir rakip'} bulunca bu sunucuda etiketlenirsin.`,
      RANGE_NOTE,
      'Bot yeniden başlatılırsa kuyruk boşalır; o zaman `/eslestir` ile tekrar gir.',
    ].join('\n'),
    fields: [
      { name: `${EMOJI.elo} ELO'n`, value: `${entry.elo}`, inline: true },
      {
        name: '🎯 Şu anki aralık',
        value: `±${range} (${entry.elo - range}–${entry.elo + range})`,
        inline: true,
      },
      {
        name: '⏳ Bekleyen',
        value: others === 0 ? 'Yalnızca sen' : `Sen + ${others} kişi`,
        inline: true,
      },
    ],
  });
}

/**
 * Kuyruktan çıkış onayı.
 * @param {import('../services/queueService.js').QueuedPlayer} entry
 */
export function leftQueueEmbed(entry) {
  return createEmbed({
    color: COLORS.success,
    title: `${EMOJI.success} Kuyruktan çıktın · ${MODE_BADGES[entry.mode]}`,
    description: 'İstediğin zaman `/eslestir` ile tekrar girebilirsin.',
  });
}

/**
 * Osu adı (yoksa Discord bahsetmesi) — kullanıcı metni Markdown'dan arındırılır.
 * @param {{ osuUsername: string | null, discordId: string }} player
 */
export const playerName = (player) =>
  player.osuUsername ? escapeMarkdown(player.osuUsername) : `<@${player.discordId}>`;
