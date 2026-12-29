import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import { roundName } from '../services/bracket.js';
import {
  APP_NAME,
  COLORS,
  EMOJI,
  MATCH_STATUS_LABELS,
  MODE_BADGES,
  TOURNAMENT_STATUS_BADGES,
} from './constants.js';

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
 * @param {string | null} [options.thumbnail] Sağ üstteki küçük resim (ör. osu! avatarı)
 * @returns {EmbedBuilder}
 */
export function createEmbed({ color, title, description, fields = [], tournamentName, thumbnail }) {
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
  if (thumbnail) embed.setThumbnail(thumbnail);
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

/**
 * İki harfli ülke kodundan bayrak emojisi (ör. "TR" → 🇹🇷). Geçersizse boş metin.
 * @param {string | null | undefined} countryCode
 * @returns {string}
 */
export function countryFlag(countryCode) {
  if (typeof countryCode !== 'string' || !/^[A-Za-z]{2}$/.test(countryCode)) return '';
  return String.fromCodePoint(
    ...[...countryCode.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
}

/**
 * osu! profilinin bağlantılı adı ve bayrağı: "🇦🇺 [mrekk](https://osu.ppy.sh/users/7562902)".
 * Ad Markdown'dan kaçışlanır.
 * @param {{ osuUserId: number, username: string, countryCode?: string | null }} profile
 * @returns {string}
 */
export function osuProfileLink({ osuUserId, username, countryCode }) {
  const flag = countryFlag(countryCode);
  const link = `[${escapeMarkdown(username)}](https://osu.ppy.sh/users/${osuUserId})`;
  return flag ? `${flag} ${link}` : link;
}

/**
 * Global rank metni: "#1.234" ya da rankı yoksa "Rank yok".
 * @param {number | null | undefined} rank
 * @returns {string}
 */
export function formatRank(rank) {
  return Number.isInteger(rank) ? `#${rank.toLocaleString('tr-TR')}` : 'Rank yok';
}

/**
 * /hesap bagla yanıtı: numaralı doğrulama adımları (osu! pembesi, avatar küçük resim).
 * @param {object} options
 * @param {import('../services/osuApi.js').OsuUserProfile} options.profile
 * @param {string} options.code
 * @param {Date} options.expiresAt
 * @param {string} options.settingsUrl osu! profil ayarları adresi
 */
export function verificationEmbed({ profile, code, expiresAt, settingsUrl }) {
  const unix = Math.floor(expiresAt.getTime() / 1000);
  return createEmbed({
    color: COLORS.osu,
    title: `${EMOJI.player} osu! hesabını doğrula`,
    description: [
      `**1.** [osu! profil ayarlarını](${settingsUrl}) aç.`,
      `**2.** **Konum (Location)** alanına bu kodu yaz ve kaydet:`,
      `\`\`\`\n${code}\n\`\`\``,
      `**3.** Aşağıdaki **${EMOJI.success} Doğrula** butonuna bas (veya \`/hesap dogrula\`).`,
    ].join('\n'),
    fields: [
      { name: 'osu! hesabı', value: osuProfileLink(profile), inline: true },
      { name: 'Kodun süresi', value: `<t:${unix}:R> dolar (10 dk)`, inline: true },
    ],
    thumbnail: profile.avatarUrl,
  });
}

/**
 * Hesap bağlandı mesajı.
 * @param {import('../services/osuApi.js').OsuUserProfile} profile
 */
export function accountLinkedEmbed(profile) {
  return createEmbed({
    color: COLORS.success,
    title: `${EMOJI.success} osu! hesabın bağlandı`,
    description: [
      `${osuProfileLink(profile)} · ${formatRank(profile.rank)}`,
      '',
      'Konum alanındaki kodu artık silebilirsin.',
    ].join('\n'),
    thumbnail: profile.avatarUrl,
  });
}

/**
 * Oyuncu profili (osu! pembesi): avatar küçük resim, bayrak + bağlantılı osu! adı,
 * rank / pp satır içi; her mod (⚔️ 1v1, 👥 2v2) için ELO, sıra ve kazanma oranı.
 * @param {import('../services/profileService.js').ProfileView} view
 */
export function profileEmbed(view) {
  const pp = Number.isFinite(view.pp)
    ? `${Math.round(view.pp).toLocaleString('tr-TR')} pp`
    : 'Bilinmiyor';

  const lines = [`${osuProfileLink(view)} · <@${view.discordId}>`];
  if (view.stale) {
    const synced = view.syncedAt ? Math.floor(Date.parse(view.syncedAt) / 1000) : null;
    lines.push(
      '',
      `${EMOJI.warning} osu! şu an yanıt vermiyor; osu! bilgileri güncel olmayabilir` +
        (synced ? ` (son güncelleme <t:${synced}:R>).` : '.'),
    );
  }

  return createEmbed({
    color: COLORS.osu,
    title: `${EMOJI.player} ${view.username}`,
    description: lines.join('\n'),
    // osu! bilgileri yan yana; her modun ELO özeti kendi satırında (mobilde de okunur).
    fields: [
      { name: '🌍 Global rank', value: formatRank(view.osuRank), inline: true },
      { name: '🎯 Performans', value: pp, inline: true },
      ...MODE_ORDER.map((mode) => ({
        name: `${EMOJI.elo} ${MODE_BADGES[mode]} ELO`,
        value: ratingSummary(view.ratings[mode]),
      })),
    ],
    thumbnail: view.avatarUrl,
  });
}

/** Profilde modların sırası. */
const MODE_ORDER = /** @type {const} */ (['1v1', '2v2']);

/**
 * Bir modun özeti: "1016 · sunucuda #3 · 12 G / 4 M · %75" veya "1000 · henüz maç yok".
 * @param {import('../db/repositories/ratingRepository.js').PlayerRating} rating
 * @returns {string}
 */
export function ratingSummary(rating) {
  if (rating.matchesPlayed === 0) return `**${rating.elo}** · henüz maç yok`;
  const winRate = Math.round((rating.wins / rating.matchesPlayed) * 100);
  const rank = rating.rank === null ? '' : ` · sunucuda #${rating.rank}`;
  return `**${rating.elo}**${rank} · ${rating.wins} G / ${rating.losses} M · %${winRate} kazanma`;
}

/**
 * Rank aralığı metni: "#1.000 – #50.000" ya da sınır yoksa "Sınır yok".
 * @param {number | null} rankMin
 * @param {number | null} rankMax
 * @returns {string}
 */
export function formatRankRange(rankMin, rankMax) {
  if (rankMin === null || rankMax === null) return 'Sınır yok';
  return `${formatRank(rankMin)} – ${formatRank(rankMax)}`;
}

/**
 * Turnuvanın özet alanları (satır içi, yan yana): durum, kontenjan, maç formatı, rank aralığı.
 * Duyuru mesajı ve /turnuva bilgi aynı alanları kullanır.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {number} participantCount
 * @returns {{ name: string, value: string, inline: boolean }[]}
 */
export function tournamentFields(tournament, participantCount) {
  return [
    { name: 'Durum', value: TOURNAMENT_STATUS_BADGES[tournament.status], inline: true },
    {
      name: `${EMOJI.player} Kontenjan`,
      value:
        `${participantCount} / ${tournament.maxParticipants}` +
        (participantCount >= tournament.maxParticipants ? ' · dolu' : ''),
      inline: true,
    },
    { name: `${EMOJI.match} Maç formatı`, value: `BO${tournament.bestOf}`, inline: true },
    {
      name: '🌍 Rank aralığı',
      value: formatRankRange(tournament.rankMin, tournament.rankMax),
      inline: true,
    },
  ];
}

/**
 * Kanaldaki turnuva duyurusu (herkes görür): mor ana renk, durum rozeti, canlı katılımcı sayısı.
 * Ad ve açıklama Markdown'dan kaçışlanır; mesaj gönderilirken bahsetmeler ayrıca kapatılır.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {number} participantCount
 */
export function tournamentAnnouncementEmbed(tournament, participantCount) {
  const lines = [];
  if (tournament.description) lines.push(escapeMarkdown(tournament.description), '');
  lines.push(`Organizatör: <@${tournament.createdBy}>`);
  return createEmbed({
    color: COLORS.info,
    title: `${EMOJI.tournament} ${escapeMarkdown(tournament.name)}`,
    description: lines.join('\n'),
    fields: tournamentFields(tournament, participantCount),
    tournamentName: tournament.name,
  });
}

/**
 * ISO 8601 zamanını Discord zaman damgasına çevirir (her kullanıcı kendi saat diliminde görür).
 * @param {string} iso
 * @returns {string} Ör. "<t:1766145600:f>"
 */
function discordTime(iso) {
  return `<t:${Math.floor(Date.parse(iso) / 1000)}:f>`;
}

/**
 * /turnuva bilgi (yalnızca soran görür): duyurudaki bilgiler + zaman çizelgesi ve iptal sebebi.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {number} participantCount
 */
export function tournamentInfoEmbed(tournament, participantCount) {
  const timeline = [`Oluşturuldu: ${discordTime(tournament.createdAt)}`];
  if (tournament.startedAt) timeline.push(`Başladı: ${discordTime(tournament.startedAt)}`);
  if (tournament.finishedAt) {
    const label = tournament.status === 'iptal' ? 'İptal edildi' : 'Bitti';
    timeline.push(`${label}: ${discordTime(tournament.finishedAt)}`);
  }
  const fields = [
    ...tournamentFields(tournament, participantCount),
    { name: '📅 Zaman çizelgesi', value: timeline.join('\n') },
  ];
  if (tournament.status === 'iptal' && tournament.cancelReason) {
    fields.push({ name: '🔴 İptal sebebi', value: escapeMarkdown(tournament.cancelReason) });
  }

  const lines = [];
  if (tournament.description) lines.push(escapeMarkdown(tournament.description), '');
  lines.push(`Organizatör: <@${tournament.createdBy}>`);
  return createEmbed({
    color: COLORS.info,
    title: `${EMOJI.tournament} ${escapeMarkdown(tournament.name)}`,
    description: lines.join('\n'),
    fields,
    tournamentName: tournament.name,
  });
}

/** Katılımcı tablosunda osu! kullanıcı adının sütun genişliği (osu! adları en fazla 15 karakter). */
const NAME_COLUMN = 15;

/**
 * Kod bloğuna girecek metni güvenli hâle getirir: ters tırnak bloğu kapatamasın, satır kaymasın.
 * @param {string} text
 * @returns {string}
 */
function codeSafe(text) {
  return text.replace(/[`\r\n]/g, "'");
}

/**
 * /turnuva katilimcilar sayfası: kod bloğunda hizalı tablo (sıra, osu! adı, ELO, rank).
 * Bayrak emojileri sabit genişliği bozduğu için tabloda kullanılmaz.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {import('../db/pagination.js').Page<import('../db/repositories/participantRepository.js').ParticipantRow> & { pageCount: number }} page
 */
export function participantListEmbed(tournament, page) {
  const summary = `${TOURNAMENT_STATUS_BADGES[tournament.status]} · ${EMOJI.player} ${page.total} / ${tournament.maxParticipants} oyuncu`;
  const lines = [summary];

  if (page.items.length === 0) {
    lines.push('', 'Henüz katılımcı yok.');
    if (tournament.status === 'kayit_acik') {
      lines.push(
        `Duyurudaki **${EMOJI.match} Katıl** butonuyla veya \`/turnuva katil\` ile katılabilirsin.`,
      );
    }
  } else {
    const offset = (page.page - 1) * page.pageSize;
    /** Sütunlar: sıra (2) · osu! adı (15) · ELO (4) · rank (10); başlık ve satırlar aynı kuralla. */
    const row = (no, name, elo, rank) =>
      `${no.padStart(2)}  ${name.padEnd(NAME_COLUMN)}  ${elo.padStart(4)}  ${rank.padStart(10)}`;
    const rows = page.items.map((item, i) =>
      row(
        String(item.seed ?? offset + i + 1),
        truncate(codeSafe(item.osuUsername ?? '(hesap yok)'), NAME_COLUMN),
        String(item.elo),
        item.osuRankAtJoin === null ? '—' : formatRank(item.osuRankAtJoin),
      ),
    );
    const seeded = page.items.some((item) => item.seed !== null);
    lines.push(
      `Sayfa **${page.page} / ${page.pageCount}** · Sıra: ${seeded ? 'seribaşı' : "sunucu ELO'su"}`,
      '```',
      row('#', 'Oyuncu', 'ELO', 'Rank'),
      ...rows,
      '```',
      'Rank: katılırken alınan osu! global rank’ı',
    );
  }

  return createEmbed({
    color: COLORS.info,
    title: `${EMOJI.player} Katılımcılar · ${escapeMarkdown(tournament.name)}`,
    description: lines.join('\n'),
    tournamentName: tournament.name,
  });
}

/**
 * Kanala giden iptal duyurusu (herkes görür). Sebep Markdown'dan kaçışlanır; mesaj gönderilirken
 * bahsetmeler ayrıca kapatılır.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {{ reason: string, actorId: string }} info
 */
export function tournamentCancelledEmbed(tournament, { reason, actorId }) {
  return createEmbed({
    color: COLORS.error,
    title: `🔴 Turnuva iptal edildi · ${escapeMarkdown(tournament.name)}`,
    description: [
      `${EMOJI.tournament} **${escapeMarkdown(tournament.name)}** iptal edildi; maç oynanmayacak.`,
      '',
      `**Sebep:** ${escapeMarkdown(reason)}`,
      `**İptal eden:** <@${actorId}>`,
    ].join('\n'),
    tournamentName: tournament.name,
  });
}

/**
 * Kanala giden başlama duyurusu: ilk turun eşleşmeleri (herkes görür). Oyuncular osu! adlarıyla,
 * hizalı kod bloğunda gösterilir; bahsetme yapılmaz. Bay geçenler "BAY" olarak yazılır.
 * 64 kişilik turnuvada en fazla 32 satır olur; açıklama sınırına sığar.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {{ firstRound: import('../db/repositories/matchRepository.js').MatchDetail[], rounds: number, roundTitle: string, participantCount: number }} input
 */
export function tournamentStartedEmbed(
  tournament,
  { firstRound, rounds, roundTitle, participantCount },
) {
  const name = (value) => truncate(codeSafe(value ?? '(hesap yok)'), NAME_COLUMN);
  const lines = firstRound.map((m) => {
    const no = String(m.position).padStart(2);
    if (m.status === 'bay') {
      const player = m.player1Id !== null ? m.player1Name : m.player2Name;
      return `${no}  ${name(player).padEnd(NAME_COLUMN)}  →  BAY (tur atlar)`;
    }
    return `${no}  ${name(m.player1Name).padEnd(NAME_COLUMN)}  vs  ${name(m.player2Name)}`;
  });
  return createEmbed({
    color: COLORS.info,
    title: `🔵 Turnuva başladı · ${escapeMarkdown(tournament.name)}`,
    description: [
      `${EMOJI.player} **${participantCount}** oyuncu · **${rounds}** tur · BO${tournament.bestOf}`,
      '',
      `**${roundTitle}**`,
      '```',
      ...lines,
      '```',
    ].join('\n'),
    tournamentName: tournament.name,
  });
}

/** Bracket sayfasında kod bloklarına ayrılan en fazla karakter (açıklama sınırı 4096'nın altında). */
const BRACKET_PAGE_BUDGET = 3600;

/** Henüz belli olmayan oyuncunun yeri. */
const TBD = '(bekleniyor)';

/**
 * Eşleşme satırı (kod bloğu içinde, sabit genişlik):
 * `▶ 1  oyuncu1          3-1   oyuncu2          Tamamlandı`. Kişinin kendi maçı `▶` ile başlar.
 * @param {import('../db/repositories/matchRepository.js').MatchDetail} m
 * @param {number | null} viewerPlayerId
 * @returns {string}
 */
export function bracketLine(m, viewerPlayerId) {
  const name = (value, id) =>
    id === null ? TBD : truncate(codeSafe(value ?? '(hesap yok)'), NAME_COLUMN);
  const own =
    viewerPlayerId !== null && (m.player1Id === viewerPlayerId || m.player2Id === viewerPlayerId);
  const mark = own ? '▶' : ' ';
  const no = String(m.position).padStart(2);
  if (m.status === 'bay') {
    const id = m.player1Id ?? m.player2Id;
    const player = m.player1Id !== null ? m.player1Name : m.player2Name;
    return `${mark}${no}  ${name(player, id).padEnd(NAME_COLUMN)}  →  BAY (tur atlar)`;
  }
  const finished = m.status === 'onaylandi' || m.status === 'duzeltildi';
  const middle = finished ? `${m.player1Score}-${m.player2Score}`.padEnd(5) : 'vs   ';
  return [
    `${mark}${no}`,
    name(m.player1Name, m.player1Id).padEnd(NAME_COLUMN),
    middle,
    name(m.player2Name, m.player2Id).padEnd(NAME_COLUMN),
    MATCH_STATUS_LABELS[m.status],
  ].join('  ');
}

/**
 * Turları sayfalara böler: her sayfa art arda gelen, açıklamaya sığan turlardan oluşur.
 * 64 kişilik ağaç (63 maç) en fazla 2 sayfa olur.
 * @param {import('../db/repositories/matchRepository.js').MatchDetail[]} matches Tur ve sıra düzeninde
 * @param {number} rounds
 * @param {number | null} viewerPlayerId
 * @returns {{ rounds: number[], text: string }[]}
 */
export function bracketPages(matches, rounds, viewerPlayerId) {
  const pages = [];
  let current = { rounds: [], text: '' };
  for (let round = 1; round <= rounds; round++) {
    const lines = matches
      .filter((m) => m.round === round)
      .map((m) => bracketLine(m, viewerPlayerId));
    const block = [`**${roundName(round, rounds)}**`, '```', ...lines, '```'].join('\n');
    if (current.rounds.length > 0 && current.text.length + block.length + 1 > BRACKET_PAGE_BUDGET) {
      pages.push(current);
      current = { rounds: [], text: '' };
    }
    current.rounds.push(round);
    current.text = current.text ? `${current.text}\n${block}` : block;
  }
  pages.push(current);
  return pages;
}

/**
 * /eslesmeler sayfası (yalnızca soran görür): tur başlıkları, hizalı kod blokları, durumlar yazıyla.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {object} view
 * @param {{ rounds: number[], text: string }} view.page
 * @param {number} view.pageNumber 1'den başlar
 * @param {number} view.pageCount
 * @param {number} view.rounds Toplam tur
 * @param {number} view.current Şu an oynanan tur
 * @param {string | null} view.ownMatchLine Kişinin sıradaki maçı ("Yarı Final · Maç 1 — rakip: X")
 */
export function bracketEmbed(
  tournament,
  { page, pageNumber, pageCount, rounds, current, ownMatchLine },
) {
  const head = [
    `${TOURNAMENT_STATUS_BADGES[tournament.status]} · ${rounds} tur · BO${tournament.bestOf}` +
      (tournament.status === 'devam_ediyor' ? ` · Şu an: **${roundName(current, rounds)}**` : ''),
  ];
  if (ownMatchLine) head.push(`${EMOJI.match} Sıradaki maçın: ${ownMatchLine}`);
  if (pageCount > 1) head.push(`Sayfa **${pageNumber} / ${pageCount}**`);
  return createEmbed({
    color: COLORS.info,
    title: `${EMOJI.match} Eşleşmeler · ${escapeMarkdown(tournament.name)}`,
    description: [...head, '', page.text, '`▶` senin maçın · skor maçtaki sırayla'].join('\n'),
    tournamentName: tournament.name,
  });
}

/**
 * Maçın iki oyuncusu ve skoru tek satırda: "**oyuncu1** 3 – 1 **oyuncu2**".
 * @param {import('../db/repositories/matchRepository.js').MatchDetail} m
 * @param {{ player1Score: number | null, player2Score: number | null }} [score]
 */
export function matchScoreLine(m, score = m) {
  const p1 = escapeMarkdown(m.player1Name ?? TBD);
  const p2 = escapeMarkdown(m.player2Name ?? TBD);
  if (score.player1Score === null || score.player2Score === null) return `**${p1}** vs **${p2}**`;
  return `**${p1}** ${score.player1Score} – ${score.player2Score} **${p2}**`;
}

/**
 * Oyuncu bildirimi (kanala, rakip görsün): rakibe ✅ Onayla / ⚠️ İtiraz et butonları eşlik eder.
 * @param {object} input
 * @param {import('../db/repositories/matchRepository.js').MatchDetail} input.match
 * @param {string} input.label "Yarı Final · Maç 1"
 * @param {{ player1Score: number, player2Score: number, winnerName: string }} input.result
 * @param {string} input.reporterId
 * @param {string} input.opponentId
 */
export function matchReportedEmbed({ match, label, result, reporterId, opponentId }) {
  return createEmbed({
    color: COLORS.info,
    title: `${EMOJI.match} Sonuç bildirildi · ${label}`,
    description: [
      matchScoreLine(match, result),
      `Kazanan: **${escapeMarkdown(result.winnerName)}**`,
      '',
      `<@${reporterId}> bu sonucu bildirdi. <@${opponentId}>, sonuç doğruysa **${EMOJI.success} Onayla**, yanlışsa **${EMOJI.warning} İtiraz et**.`,
    ].join('\n'),
    tournamentName: match.tournamentName,
  });
}

/**
 * Kesinleşen sonuç (kanala): skor, kazanan, kazananın sonraki maçı.
 * @param {import('../services/matchResultService.js').ResultOutcome & { label: string, nextLabel: string | null, title?: string, notes?: string[] }} outcome
 *   notes: düzeltmede eski sonuç, sebep, düzelten (hazır Markdown satırları)
 */
export function matchConfirmedEmbed({ match, label, nextMatch, nextLabel, title, notes = [] }) {
  const winnerName = match.winnerId === match.player1Id ? match.player1Name : match.player2Name;
  const lines = [matchScoreLine(match), `Kazanan: **${escapeMarkdown(winnerName ?? TBD)}**`];
  if (nextMatch && nextLabel) {
    const opponent =
      nextMatch.player1Id === match.winnerId ? nextMatch.player2Name : nextMatch.player1Name;
    const opponentKnown = nextMatch.player1Id !== null && nextMatch.player2Id !== null;
    lines.push(
      '',
      opponentKnown
        ? `Sıradaki maç: **${nextLabel}** — rakibi **${escapeMarkdown(opponent ?? TBD)}**`
        : `Sıradaki maç: **${nextLabel}** — rakibi bekleniyor`,
    );
  }
  if (notes.length > 0) lines.push('', ...notes);
  return createEmbed({
    color: COLORS.success,
    title: `${EMOJI.success} ${title ?? 'Sonuç onaylandı'} · ${label}`,
    description: lines.join('\n'),
    tournamentName: match.tournamentName,
  });
}

/**
 * İtiraz (kanala): turnuva yöneticisine haber verilir.
 * @param {object} input
 * @param {import('../db/repositories/matchRepository.js').MatchDetail} input.match
 * @param {string} input.label
 * @param {string} input.actorId İtiraz eden
 * @param {string} input.managerId Turnuvayı açan kişi
 * @param {boolean} [input.counter] true: rakip farklı bir sonuç bildirdi (ters bildirim)
 */
export function matchDisputedEmbed({ match, label, actorId, managerId, counter = false }) {
  return createEmbed({
    color: COLORS.warning,
    title: `${EMOJI.warning} Sonuca itiraz edildi · ${label}`,
    description: [
      `${matchScoreLine(match, { player1Score: null, player2Score: null })} · durum: **İtiraz**`,
      '',
      counter
        ? `<@${actorId}> rakibinin bildirdiğinden farklı bir sonuç bildirdi.`
        : `<@${actorId}> bildirilen sonuca itiraz etti.`,
      `<@${managerId}>, doğru sonucu \`/sonuc bildir\` veya \`/sonuc duzelt\` ile kaydedebilirsin (sunucu yöneticileri de çözebilir).`,
    ].join('\n'),
    tournamentName: match.tournamentName,
  });
}

/**
 * Düzeltme onay sorusu (yalnızca yönetici görür).
 * @param {object} input
 * @param {import('../db/repositories/matchRepository.js').MatchDetail} input.match
 * @param {string} input.label
 * @param {{ player1Score: number, player2Score: number }} input.result
 * @param {string} input.reason
 * @param {number} input.expiresAt ms
 */
export function correctionConfirmEmbed({ match, label, result, reason, expiresAt }) {
  const finalized = match.status === 'onaylandi' || match.status === 'duzeltildi';
  return createEmbed({
    color: COLORS.warning,
    title: `${EMOJI.warning} Sonucu düzeltmek istiyor musun?`,
    description: [
      `${EMOJI.match} **${label}** · ${MATCH_STATUS_LABELS[match.status]}`,
      `Şu an: ${finalized ? matchScoreLine(match) : 'kesin sonuç yok'}`,
      `Yeni:  ${matchScoreLine(match, result)}`,
      `**Sebep:** ${escapeMarkdown(reason)}`,
      '',
      finalized
        ? 'Kazanan değişirse sonraki maçta eski kazananın yerini alır. İşlem denetim kaydına yazılır.'
        : 'Bu sonuç kesinleşir ve kazanan sonraki maça geçer. İşlem denetim kaydına yazılır.',
      `Kanala düzeltme duyurusu yapılır. Onay <t:${Math.floor(expiresAt / 1000)}:R> geçersiz olur.`,
    ].join('\n'),
    tournamentName: match.tournamentName,
  });
}

/**
 * Şampiyon duyurusu (kanala, özel embed): osu! avatarı, bağlantılı ad, final skoru, finalist.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {object} input
 * @param {import('../db/repositories/playerRepository.js').Player} input.champion
 * @param {import('../db/repositories/matchRepository.js').MatchDetail} input.final
 * @param {number} input.participantCount
 */
export function championEmbed(tournament, { champion, final, participantCount }) {
  const runnerUp = final.winnerId === final.player1Id ? final.player2Name : final.player1Name;
  const name = champion.osuUsername ?? '(hesap yok)';
  const link =
    champion.osuUserId !== null
      ? osuProfileLink({
          osuUserId: champion.osuUserId,
          username: name,
          countryCode: champion.osuCountryCode,
        })
      : escapeMarkdown(name);
  return createEmbed({
    color: COLORS.osu,
    title: `${EMOJI.tournament} Şampiyon: ${escapeMarkdown(name)}`,
    description: [
      `**${escapeMarkdown(tournament.name)}** tamamlandı! Tebrikler ${link} (<@${champion.discordId}>) 🎉`,
    ].join('\n'),
    fields: [
      { name: `${EMOJI.match} Final`, value: matchScoreLine(final), inline: true },
      { name: '🥈 Finalist', value: escapeMarkdown(runnerUp ?? TBD), inline: true },
      { name: `${EMOJI.player} Katılımcı`, value: String(participantCount), inline: true },
      { name: 'Durum', value: TOURNAMENT_STATUS_BADGES.tamamlandi, inline: true },
    ],
    thumbnail: champion.osuAvatarUrl,
    tournamentName: tournament.name,
  });
}

/**
 * /yardim: komut listesi, lobide yazılanlar ve hesap bağlı değilse ilk adım.
 * @param {object} input
 * @param {{ usage: string, description: string }[]} input.playerCommands
 * @param {{ usage: string, description: string }[]} input.adminCommands Yönetici değilse boş
 * @param {boolean} input.linked osu! hesabı bağlı mı
 */
export function helpEmbed({ playerCommands, adminCommands, linked }) {
  const list = (commands) => commands.map((c) => `\`${c.usage}\`: ${c.description}`).join('\n');
  const sections = [];
  if (!linked) {
    sections.push(
      `${EMOJI.warning} **İlk adım:** osu! hesabın bağlı değil → \`/hesap bagla\` ile bağla.`,
    );
  }
  sections.push(`**${EMOJI.player} Oyuncu komutları**\n${list(playerCommands)}`);
  if (adminCommands.length > 0) {
    sections.push(`**🛠️ Yönetici komutları**\n${list(adminCommands)}`);
  }
  return infoEmbed(`${EMOJI.info} Lumia yardım`, sections.join('\n\n'), {
    fields: [
      {
        name: `${EMOJI.match} osu! lobisinde (yalnızca kaptanlar yazar)`,
        value: [
          'Havuz oylaması: havuzun numarası, ör. `2`',
          'Ban veya pick sırası sendeyse: yalnızca map kodu, ör. `NM1`',
          'Map oynanırken lobiden çıkan hemen hükmen kaybeder; map aralarında 3 dakikan var.',
          'Roll’u, map ve mod ayarını, skoru ve ELO’yu Lumia halleder.',
        ].join('\n'),
      },
    ],
  });
}
