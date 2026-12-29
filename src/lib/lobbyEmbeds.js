/**
 * Canlı maç mesajı (Faz 8–9): eşleşme duyurusu, lobi her adımda ilerledikçe bu embed ile
 * güncellenir. İki takım iki sütunda, havuz adı ve ELO'su, 🎲 roll sonuçları, 🚫 banlar ve
 * oynanan mapler (kazanan, skorlar), maç skoru; maç bitince ELO değişimi; osu! lobisi Link
 * butonu. Durum her zaman yazıyla da belirtilir (yalnızca emojiyle değil).
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, escapeMarkdown } from 'discord.js';
import { COLORS, EMOJI, MODE_BADGES } from './constants.js';
import { createEmbed } from './embeds.js';
import { POOL_EMOJI } from './poolEmbeds.js';
import { playerName } from './rankedEmbeds.js';

/** osu! multiplayer geçmiş sayfası. */
export const lobbyUrl = (lobbyId) => `https://osu.ppy.sh/mp/${lobbyId}`;

/** @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match @param {1 | 2} team */
const captainName = (match, team) => playerName(match.players.find((p) => p.team === team));

/** 1v1: oyuncu adı; 2v2: `kaptan takımı`. */
const sideName = (match, team) =>
  match.mode === '2v2' ? `${captainName(match, team)} takımı` : captainName(match, team);

const formatScore = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Ban ve oynanan mapler; hizalı satırlar. */
function draftValue(match, view) {
  const lines = [];
  if (view.bans.length > 0) {
    lines.push(
      `🚫 ${view.bans.map((b) => `${sideName(match, b.team)}: ${b.slot ?? 'atlandı'}`).join(' · ')}`,
    );
  }
  for (const p of view.played) {
    const who = p.pickedBy ? sideName(match, p.pickedBy) : 'tiebreaker';
    lines.push(
      `\`${p.slot.padEnd(3)}\` ${who} seçti · ✅ **${sideName(match, p.winnerTeam)}** (${formatScore(p.totals[1])} – ${formatScore(p.totals[2])})`,
    );
  }
  if (view.currentSlot) lines.push(`▶️ \`${view.currentSlot.padEnd(3)}\` oynanıyor`);
  return lines.length > 0 ? lines.join('\n') : null;
}

/**
 * Aşama satırı.
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match
 * @param {import('../services/lobbyManager.js').LobbyView} view
 */
function phaseLine(match, view) {
  if (match.status === 'iptal') {
    return `🔴 İptal: ${match.cancelReason ?? '—'} ELO değişmedi.`;
  }
  if (match.status === 'tamamlandi') {
    const winner = captainName(match, match.winnerTeam);
    return match.resultType === 'hukmen'
      ? `⚪ Tamamlandı (hükmen): ${winner} ${match.mode === '2v2' ? 'takımı ' : ''}kazandı, rakip lobide değildi.`
      : `🏆 Tamamlandı: **${sideName(match, 1)} (${match.team1Score}) - ${sideName(match, 2)} (${match.team2Score})**. Kazanan: **${sideName(match, match.winnerTeam)}**.`;
  }
  const score = `${sideName(match, 1)} (${view.score[1]}) - ${sideName(match, 2)} (${view.score[2]})`;
  switch (view.phase) {
    case 'sirada':
      return `⏳ Sırada (${view.queuePosition}.): Lumia’nın açık lobi sınırı dolu, yer açılınca lobi açılacak.`;
    case 'olusturuluyor':
      return '🛠️ osu! lobisi açılıyor…';
    case 'katilma':
      return '🟡 Lobiye katılın: osu!’da Lumia’nın davetine tıklayın. **3 dakika** içinde gelmeyen taraf hükmen kaybeder.';
    case 'havuz_oylama':
      return '🗳️ Havuz oylaması: kaptanlar lobide numara yazıyor (aynıysa o havuz, farklıysa rastgele).';
    case 'roll':
      return '🎲 Roll: kaptanlar lobide `!roll` yazıyor; yüksek atan ilk seçimi yapar.';
    case 'ban':
      return `🚫 Ban: sıra **${sideName(match, view.turn)}**’da (lobide \`ban NM2\` gibi yazılır, 90 sn).`;
    case 'pick':
      return `🎯 ${score} · Seçim sırası **${sideName(match, view.turn)}**’da (lobide \`pick HD1\` gibi, 90 sn).`;
    case 'bekleniyor':
      return `⏱️ ${score} · ${view.currentSlot} birazdan başlıyor (herkes hazır olunca veya 120 sn sonra).`;
    case 'oynaniyor':
      return `🔵 ${score} · ${view.currentSlot} oynanıyor; skor bitince otomatik yazılır.`;
    case 'yedek':
      return `${EMOJI.warning} ${view.fallbackReason ?? 'osu! lobisi açılamadı.'} Maçı osu!’da kendiniz kurup oynayın; sonucu \`/mac sonuc\` ile bildirin.`;
    default:
      return 'osu! lobisi kapandı. Maçı bitirdiyseniz sonucu `/mac sonuc` ile bildirin.';
  }
}

/**
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match
 * @param {import('../services/lobbyManager.js').LobbyView} view
 */
export function lobbyMatchEmbed(match, view) {
  const joined = new Set(view.joinedPlayerIds);
  const showJoin = view.phase === 'katilma';
  const teamField = (team) => ({
    name:
      match.mode === '1v1'
        ? `${team}. oyuncu`
        : `${team}. takım (${team === 1 ? 'kırmızı' : 'mavi'})`,
    value: match.players
      .filter((p) => p.team === team)
      .map((p) => {
        const mark = showJoin ? (joined.has(p.playerId) ? '✅ geldi · ' : '⏳ bekleniyor · ') : '';
        const elo =
          p.eloAfter === null || p.eloAfter === undefined
            ? `${p.eloBefore}`
            : `${p.eloAfter - p.eloBefore >= 0 ? '+' : ''}${p.eloAfter - p.eloBefore} → ${p.eloAfter}`;
        return `${mark}<@${p.discordId}> · ${playerName(p)} · ${EMOJI.elo} ${elo}`;
      })
      .join('\n'),
    inline: true,
  });

  let poolValue = '—';
  if (view.pool) poolValue = `**${escapeMarkdown(view.pool.name)}** · ELO ${view.pool.elo}`;
  else if (match.mapPoolName)
    poolValue = `**${escapeMarkdown(match.mapPoolName)}** · ELO ${match.mapPoolElo}`;
  else if (view.phase === 'havuz_oylama') {
    poolValue = view.choices
      .map((c, i) => `${i + 1}) ${escapeMarkdown(c.name)} [${c.elo}]`)
      .join('\n');
  }

  const roll = (team) => view.rolls[team] ?? (team === 1 ? match.team1Roll : match.team2Roll);
  const r1 = roll(1);
  const r2 = roll(2);
  const rollValue =
    r1 === null && r2 === null
      ? '—'
      : `${captainName(match, 1)}: **${r1 ?? '…'}** · ${captainName(match, 2)}: **${r2 ?? '…'}**`;

  const finished = match.status === 'tamamlandi' || match.status === 'iptal';
  const draft = draftValue(match, view);
  return createEmbed({
    color: match.status === 'iptal' ? COLORS.error : finished ? COLORS.success : COLORS.osu,
    title: `${EMOJI.match} Maç #${match.id} · ${MODE_BADGES[match.mode]}`,
    description: phaseLine(match, view),
    fields: [
      teamField(1),
      teamField(2),
      { name: `${POOL_EMOJI} Havuz`, value: poolValue, inline: false },
      { name: '🎲 Roll', value: rollValue, inline: false },
      ...(draft ? [{ name: '🗺️ Mapler', value: draft.slice(0, 1024), inline: false }] : []),
    ],
  });
}

/**
 * Mesajın tamamı: embed + (lobi açıksa) osu! lobisi Link butonu.
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match
 * @param {import('../services/lobbyManager.js').LobbyView} view
 */
export function lobbyMatchMessage(match, view) {
  const lobbyId = view.lobbyId ?? match.lobbyId;
  const components = lobbyId
    ? [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setURL(lobbyUrl(lobbyId))
            .setEmoji('🔗')
            .setLabel('osu! lobisi'),
        ),
      ]
    : [];
  return { embeds: [lobbyMatchEmbed(match, view)], components, allowedMentions: { parse: [] } };
}
