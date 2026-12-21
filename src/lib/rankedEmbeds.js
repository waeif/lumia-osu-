/**
 * Eşleştirme kuyruğu ve eşleştirme maçı embed'leri (Faz 7). Hepsi `embeds.js` içindeki ortak
 * `createEmbed` ve palet ile üretilir; mod her başlıkta rozetle (⚔️ 1v1 / 👥 2v2) yazılır.
 */
import { escapeMarkdown } from 'discord.js';
import { BASE_RANGE, MAX_RANGE, RANGE_STEP, RANGE_STEP_MS } from '../services/matchmaking.js';
import { COLORS, EMOJI, MODE_BADGES } from './constants.js';
import { formatDelta } from '../services/elo.js';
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

/** Maçın oyuncularını takım takım yazar: "oyuncu1 (1000) + oyuncu4 (980)". */
const teamLine = (match, team) =>
  match.players
    .filter((p) => p.team === team)
    .map((p) => `${playerName(p)} (${p.eloBefore})`)
    .join(' + ');

/** Eşleştirme maçı durumlarının kullanıcıya görünen adı. */
export const RANKED_STATUS_LABELS = Object.freeze({
  lobi_bekliyor: '🟡 Lobi bekleniyor',
  devam_ediyor: '🔵 Devam ediyor',
  tamamlandi: '⚪ Tamamlandı',
  iptal: '🔴 İptal',
});

/**
 * Kuyrukta olmayan kişinin durumu: bitmemiş maçı (varsa) ve sunucuda bekleyenler.
 * @param {object} input
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch | undefined} input.activeMatch
 * @param {Record<'1v1' | '2v2', number>} input.counts
 */
export function notQueuedEmbed({ activeMatch, counts }) {
  const fields = [
    { name: `${MODE_BADGES['1v1']} kuyruğu`, value: `${counts['1v1']} kişi`, inline: true },
    { name: `${MODE_BADGES['2v2']} kuyruğu`, value: `${counts['2v2']} kişi`, inline: true },
  ];
  if (activeMatch) {
    return createEmbed({
      color: COLORS.info,
      title: `${EMOJI.match} Bitmemiş maçın var · ${MODE_BADGES[activeMatch.mode]}`,
      description: [
        `**1. takım:** ${teamLine(activeMatch, 1)}`,
        `**2. takım:** ${teamLine(activeMatch, 2)}`,
        `Durum: ${RANKED_STATUS_LABELS[activeMatch.status]}`,
        '',
        'Maç bitince sonucu `/mac sonuc` ile bildir; rakip onaylayınca ELO güncellenir.',
      ].join('\n'),
      fields,
    });
  }
  return createEmbed({
    color: COLORS.info,
    title: `${EMOJI.info} Kuyrukta değilsin`,
    description:
      'Kuyruğa girmek için `/eslestir` yaz. Bot yeniden başlatıldıysa kuyruk boşalmış olabilir.',
    fields,
  });
}

/** @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match @param {1 | 2} team */
const teamAverage = (match, team) => {
  const members = match.players.filter((p) => p.team === team);
  return Math.round(members.reduce((sum, p) => sum + p.eloBefore, 0) / members.length);
};

/**
 * Eşleşme duyurusu (kanala): mod rozeti, takımlar ve ELO'lar, bir sonraki adım.
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match
 */
export function matchFoundEmbed(match) {
  const teamField = (team) => ({
    name:
      match.mode === '1v1'
        ? `${team}. oyuncu`
        : `${team}. takım (ort. ${teamAverage(match, team)})`,
    value: match.players
      .filter((p) => p.team === team)
      .map((p) => `<@${p.discordId}> · ${playerName(p)} · ${EMOJI.elo} ${p.eloBefore}`)
      .join('\n'),
    inline: true,
  });
  return createEmbed({
    color: COLORS.info,
    title: `${EMOJI.match} Eşleşme bulundu · ${MODE_BADGES[match.mode]}`,
    description: [
      `Maç **#${match.id}** · Durum: ${RANKED_STATUS_LABELS[match.status]}`,
      'Maçı osu!’da oynayın; bitince bir oyuncu sonucu `/mac sonuc` ile bildirsin, rakip onaylasın.',
    ].join('\n'),
    fields: [teamField(1), teamField(2)],
  });
}

/** Takımın adları: "oyuncu1 + oyuncu4". */
const teamNames = (match, team) =>
  match.players
    .filter((p) => p.team === team)
    .map(playerName)
    .join(' + ');

/**
 * Skor satırı (takım 1 solda): "**oyuncu1** 3 – 1 **oyuncu2**".
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match
 * @param {number} team1Score
 * @param {number} team2Score
 */
export const rankedScoreLine = (match, team1Score, team2Score) =>
  `**${teamNames(match, 1)}** ${team1Score} – ${team2Score} **${teamNames(match, 2)}**`;

/**
 * Bildirim (kanala): rakip takım ✅ Onayla / ⚠️ İtiraz et ile yanıtlar.
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match Bekleyen bildirimli
 */
export function rankedReportedEmbed(match) {
  const opponents = match.players
    .filter((p) => p.team !== match.reportedTeam)
    .map((p) => `<@${p.discordId}>`)
    .join(' ');
  return createEmbed({
    color: COLORS.warning,
    title: `📝 Sonuç bildirildi · ${MODE_BADGES[match.mode]}`,
    description: [
      `<@${match.reportedBy}> maç **#${match.id}** sonucunu bildirdi:`,
      rankedScoreLine(match, match.reportedTeam1Score, match.reportedTeam2Score),
      '',
      `${opponents}: doğruysa **✅ Onayla** (ELO güncellenir), yanlışsa **⚠️ İtiraz et**.`,
    ].join('\n'),
  });
}

/**
 * Maç tamamlandı (kanala): skor ve her oyuncunun puan değişimi ("+16 → 1016").
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match Tamamlanmış
 * @param {import('../services/elo.js').EloResult[]} results
 */
export function rankedCompletedEmbed(match, results) {
  const byId = new Map(results.map((r) => [r.playerId, r]));
  const teamField = (team) => ({
    name: `${team === match.winnerTeam ? '🏅 Kazanan' : 'Kaybeden'} · ${team}. ${match.mode === '1v1' ? 'oyuncu' : 'takım'}`,
    value: match.players
      .filter((p) => p.team === team)
      .map((p) => {
        const r = byId.get(p.playerId);
        return `${playerName(p)}: ${EMOJI.elo} ${r ? formatDelta(r.delta, r.eloAfter) : '—'}`;
      })
      .join('\n'),
    inline: true,
  });
  return createEmbed({
    color: COLORS.success,
    title: `${EMOJI.success} Maç tamamlandı · ${MODE_BADGES[match.mode]}`,
    description: `Maç **#${match.id}**: ${rankedScoreLine(match, match.team1Score, match.team2Score)}`,
    fields: [teamField(1), teamField(2)],
  });
}

/**
 * İtiraz (kanala): bildirim sıfırlandı, maç sürüyor.
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match
 * @param {string} actorId İtiraz eden
 */
export function rankedDisputedEmbed(match, actorId) {
  return createEmbed({
    color: COLORS.warning,
    title: `${EMOJI.warning} Sonuca itiraz edildi · ${MODE_BADGES[match.mode]}`,
    description: [
      `<@${actorId}> maç **#${match.id}** için bildirilen sonuca itiraz etti; bildirim sıfırlandı, ELO değişmedi.`,
      'Anlaştığınız sonucu `/mac sonuc` ile yeniden bildirin.',
    ].join('\n'),
  });
}
