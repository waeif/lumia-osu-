/**
 * osu! lobi akışı — **saf durum makinesi** (Faz 8–9). IRC, veritabanı, Discord ve saat yoktur:
 * `step(durum, olay, random, now)` yeni durumu ve yapılacak işleri (`actions`) döndürür; işleri
 * `lobbyManager` uygular. Rastgelelik ve saat dışarıdan verilir, testler deterministiktir.
 *
 * Akış: olusturuluyor → katilma (3 dk) → havuz_oylama (60 sn) → (otomatik roll) → ban (90 sn)
 *   → pick (90 sn) → bekleniyor (120 sn) → oynaniyor → (sonraki pick | TB) → bitti
 *   - Katılma süresi dolunca: eksik takım hükmen kaybeder; iki takım da eksikse maç iptal.
 *   - Oylama: iki kaptan numara yazar; aynıysa o havuz, farklıysa ikisinden biri rastgele.
 *     Süre dolarsa oy veren tek kaptanın havuzu; kimse oy vermezse seçeneklerden biri rastgele.
 *   - Roll: iki kaptan adına Lumia atar (1–100, eşitlikte yeniden). Yüksek gelen takım ilk
 *     seçimi yapar.
 *   - Ban/pick (kurallar `draftRules.js`): sırası gelen kaptan yalnızca map kodunu yazar (`NM2`);
 *     ban aşamasındaysa banlanır, pick aşamasındaysa seçilir. Süre dolarsa ban atlanır, pick'te
 *     kalanlardan biri rastgele seçilir. Lumia mapi ve modu
 *     koyar; herkes hazır olunca veya 120 sn sonra başlatır.
 *   - Skor yalnızca BanchoBot'un "X finished playing (Score: N, …)" satırlarından okunur;
 *     her mapten sonra lobiye `a (1) - b (0)` yazılır. 4 map alan kazanır, ELO otomatik işlenir.
 *     3 mapi olan taraf için `MAÇ PUANI`, 3–3'te `TB HYPE!` yazılır.
 *   - Map oynanırken lobiden çıkan oyuncunun takımı hemen hükmen kaybeder. Diğer aşamalarda her
 *     çıkışta lobiye kalan süre yazılır; 3 dk içinde dönmezse takımı hükmen kaybeder.
 *   - Lobide yalnızca maçtaki kaptanların numarası ve ban-pick'i sayılır.
 *   - osu! sohbetinde satır sonu yoktur: alt alta yazılan havuz listesi satır başına bir mesajdır.
 */
import { userKey } from './banchoParser.js';
import {
  WIN_SCORE,
  banOptions,
  bansEnabled,
  formatScore,
  mapLabel,
  modsFor,
  parseDraftCommand,
  pickOptions,
  slotList,
  teamTotals,
} from './draftRules.js';
import { nearestPools } from './mapPoolService.js';

export const JOIN_TIMEOUT_MS = 3 * 60_000;
export const VOTE_TIMEOUT_MS = 60_000;
export const DRAFT_TIMEOUT_MS = 90_000;
export const READY_TIMEOUT_MS = 120_000;
export const REJOIN_TIMEOUT_MS = 3 * 60_000;
/** "The match has finished!" sonrası geç gelen skor satırları için kısa bekleme. */
export const SETTLE_MS = 3000;
/** `!mp start` geri sayımı (sn). */
export const START_COUNTDOWN_S = 5;
/** Oylamaya çıkan havuz sayısı (yol haritası: 3–6). */
export const POOL_CHOICES = 6;
export const ROLL_MAX = 100;

/** Takım renkleri (2v2, TeamVs): 1. takım kırmızı, 2. takım mavi. */
export const TEAM_COLORS = Object.freeze({ 1: 'red', 2: 'blue' });

/**
 * @typedef {'olusturuluyor' | 'katilma' | 'havuz_oylama' | 'ban' | 'pick'
 *   | 'bekleniyor' | 'oynaniyor' | 'bitti'} LobbyPhase
 *
 * @typedef {object} LobbyPlayer
 * @property {number} playerId
 * @property {string} name osu! adı (lobide gösterilen)
 * @property {string} key Karşılaştırma anahtarı (`userKey`)
 * @property {1 | 2} team
 * @property {boolean} captain Takımın en yüksek ELO'lu oyuncusu (oy verir, ban/pick yapar)
 * @property {boolean} joined
 * @property {number | null} leaveDeadline Maç sırasında çıktıysa dönmesi gereken an (ms)
 *
 * @typedef {{ id: number, name: string, elo: number, maps: import('./draftRules.js').DraftMap[] }} PoolChoice
 *
 * @typedef {object} PlayedMap
 * @property {string} slot
 * @property {1 | 2 | null} pickedBy null: TB
 * @property {1 | 2} winnerTeam
 * @property {{ 1: number, 2: number }} totals
 *
 * @typedef {object} LobbyState
 * @property {number} matchId
 * @property {'1v1' | '2v2'} mode
 * @property {LobbyPhase} phase
 * @property {number | null} lobbyId
 * @property {number} matchElo Maçtaki oyuncuların ortalama ELO'su (havuz seçimi)
 * @property {LobbyPlayer[]} players
 * @property {PoolChoice[]} choices Oylamadaki havuzlar
 * @property {{ 1: number | null, 2: number | null }} votes Seçenek sırası (0'dan)
 * @property {PoolChoice | null} pool Seçilen havuz
 * @property {{ 1: number | null, 2: number | null }} rolls
 * @property {1 | 2 | null} firstPickTeam
 * @property {{ team: 1 | 2, slot: string | null }[]} bans slot null: süre doldu, ban atlandı
 * @property {(1 | 2)[]} banQueue Ban sırası bekleyen takımlar
 * @property {PlayedMap[]} played Oynanan mapler (sırayla)
 * @property {{ 1: number, 2: number }} score Kazanılan map sayısı
 * @property {1 | 2 | null} turn Ban/pick sırası
 * @property {(import('./draftRules.js').DraftMap & { pickedBy: 1 | 2 | null }) | null} current
 * @property {Record<string, number>} mapScores Oynanan mapte userKey → skor
 * @property {boolean} settling Map bitti, geç skor satırları bekleniyor
 * @property {number} timerToken Son kurulan zamanlayıcının kimliği (eskiler yok sayılır)
 * @property {number | null} joinDeadline Katılma süresinin bittiği an (ms)
 * @property {number} leaveToken Lobiden çıkan oyuncu zamanlayıcısı (dönünce geçersiz)
 * @property {string | null} note Son olayın kısa açıklaması (Discord mesajı için)
 *
 * @typedef {{ type: 'say', text: string }
 *   | { type: 'timer', ms: number, token: number, kind?: 'leave' }
 *   | { type: 'persistLobby', lobbyId: number }
 *   | { type: 'persistPool', poolId: number | null }
 *   | { type: 'persistRolls', team1Roll: number, team2Roll: number, firstPickTeam: 1 | 2 }
 *   | { type: 'forfeit', winnerTeam: 1 | 2 }
 *   | { type: 'complete', team1Score: number, team2Score: number }
 *   | { type: 'cancel', reason: string }
 *   | { type: 'close' }
 *   | { type: 'release' }
 *   | { type: 'publish' }} LobbyAction
 *
 * @typedef {{ type: 'created', lobbyId: number }
 *   | { type: 'bancho', event: import('./banchoParser.js').BanchoEvent }
 *   | { type: 'chat', from: string, text: string }
 *   | { type: 'timeout', token: number, kind?: 'leave' }} LobbyEvent
 */

/**
 * Lobi adı: `Lumia #12: oyuncu1 vs oyuncu2` (2v2'de kaptanlar ve "takımı").
 * @param {LobbyState} state
 */
export function lobbyTitle(state) {
  const captain = (team) => state.players.find((p) => p.team === team && p.captain).name;
  const side = (team) => (state.mode === '2v2' ? `(${captain(team)})` : captain(team));
  return `Lumia #${state.matchId}: ${side(1)} vs ${side(2)}`.slice(0, 60);
}

/**
 * Eşleşmeden başlangıç durumu.
 * @param {object} input
 * @param {Pick<import('../db/repositories/rankedMatchRepository.js').RankedMatch, 'id' | 'mode' | 'players'>} input.match
 * @param {{ id: number, name: string, elo: number }[]} input.pools Sunucunun havuzları (`listForMatching`)
 * @param {(poolId: number) => import('./draftRules.js').DraftMap[]} [input.loadMaps] Yalnızca
 *   oylamaya çıkan havuzlar için çağrılır
 * @returns {LobbyState}
 */
export function createLobbyState({ match, pools, loadMaps = () => [] }) {
  const seen = new Set();
  const players = match.players.map((p) => {
    // Oyuncular takım, sonra ELO (yüksekten) sıralı gelir: takımın ilki kaptandır.
    const captain = !seen.has(p.team);
    seen.add(p.team);
    const name = p.osuUsername ?? `oyuncu${p.playerId}`;
    return {
      playerId: p.playerId,
      name,
      key: userKey(name),
      team: p.team,
      captain,
      joined: false,
      leaveDeadline: null,
    };
  });
  const matchElo = Math.round(
    match.players.reduce((sum, p) => sum + p.eloBefore, 0) / match.players.length,
  );
  return {
    matchId: match.id,
    mode: match.mode,
    phase: 'olusturuluyor',
    lobbyId: null,
    matchElo,
    players,
    choices: nearestPools(matchElo, POOL_CHOICES, pools).map(({ id, name, elo }) => ({
      id,
      name,
      elo,
      maps: loadMaps(id),
    })),
    votes: { 1: null, 2: null },
    pool: null,
    rolls: { 1: null, 2: null },
    firstPickTeam: null,
    bans: [],
    banQueue: [],
    played: [],
    score: { 1: 0, 2: 0 },
    turn: null,
    current: null,
    mapScores: {},
    settling: false,
    timerToken: 0,
    joinDeadline: null,
    leaveToken: 0,
    note: null,
  };
}

const other = (team) => (team === 1 ? 2 : 1);

/** Lobide ve Discord'da takımın adı: 1v1 oyuncu adı, 2v2 `kaptan takımı`. */
export function teamName(s, team) {
  const captain = s.players.find((p) => p.team === team && p.captain).name;
  return s.mode === '2v2' ? `${captain} takımı` : captain;
}

/** `a (1) - b (0)` */
export const scoreLine = (s) =>
  `${teamName(s, 1)} (${s.score[1]}) - ${teamName(s, 2)} (${s.score[2]})`;

/** @param {() => number} random @param {number} n @returns {number} 0 … n-1 */
const randomIndex = (random, n) => Math.min(n - 1, Math.floor(random() * n));
/** @param {() => number} random @returns {number} 1 … 100 */
const randomRoll = (random) => 1 + randomIndex(random, ROLL_MAX);

/** @param {LobbyState} s @param {string} name */
const playerByName = (s, name) => s.players.find((p) => p.key === userKey(name));

/** Takımın tüm oyuncuları lobide mi? */
const teamPresent = (s, team) => s.players.filter((p) => p.team === team).every((p) => p.joined);

/** Alt alta yazılacak satırlar: osu! sohbetinde satır sonu olmadığı için her satır ayrı mesaj. */
const sayLines = (actions, lines) => {
  for (const text of lines) actions.push({ type: 'say', text });
};

/** 180000 → `3 dakika`, 130000 → `2 dakika 10 saniye`. */
function formatDuration(ms) {
  const total = Math.max(1, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return [minutes && `${minutes} dakika`, seconds && `${seconds} saniye`].filter(Boolean).join(' ');
}

/** Yeni zamanlayıcı: eski zamanlayıcıların olayları artık yok sayılır. */
function withTimer(s, ms, actions) {
  const token = s.timerToken + 1;
  actions.push({ type: 'timer', ms, token });
  return { ...s, timerToken: token };
}

/** Oylamaya geçer; tek havuz varsa doğrudan roll, havuz yoksa iptal (`startDraft`). */
function startVoting(s, random, actions) {
  if (s.choices.length <= 1) {
    const pool = s.choices[0];
    if (!pool) return startDraft(s, actions);
    actions.push({ type: 'say', text: `Herkes geldi. Havuz: ${pool.name} (ELO ${pool.elo}).` });
    actions.push({ type: 'persistPool', poolId: pool.id });
    return autoRoll({ ...s, pool }, random, actions);
  }
  sayLines(actions, [
    `Herkes geldi. Kaptanlar havuz numarası yazsın (${VOTE_TIMEOUT_MS / 1000} sn):`,
    ...s.choices.map((p, i) => `${i + 1}) ${p.name} [${p.elo}]`),
  ]);
  actions.push({ type: 'publish' });
  return withTimer(
    { ...s, phase: 'havuz_oylama', note: 'Havuz oylaması' },
    VOTE_TIMEOUT_MS,
    actions,
  );
}

/**
 * Oylamayı sonuçlandırır. Kural: aynı → o, farklı → ikisinden biri rastgele; tek oy → o;
 * oy yok → seçeneklerden biri rastgele.
 * @param {LobbyState} s
 * @param {() => number} random
 * @returns {{ index: number, how: string }}
 */
export function resolveVote(s, random) {
  const a = s.votes[1];
  const b = s.votes[2];
  if (a !== null && b !== null) {
    if (a === b) return { index: a, how: 'iki kaptan da aynı havuzu seçti' };
    return { index: randomIndex(random, 2) === 0 ? a : b, how: 'oylar farklı, rastgele seçildi' };
  }
  if (a !== null || b !== null) return { index: a ?? b, how: 'yalnızca bir kaptan oy verdi' };
  return {
    index: randomIndex(random, s.choices.length),
    how: 'kimse oy vermedi, rastgele seçildi',
  };
}

function finishVoting(s, random, actions) {
  const { index, how } = resolveVote(s, random);
  const pool = s.choices[index];
  actions.push({ type: 'say', text: `Havuz: ${pool.name} (${how}).` });
  actions.push({ type: 'persistPool', poolId: pool.id });
  return autoRoll({ ...s, pool }, random, actions);
}

/** Roll'u iki kaptan adına Lumia atar (eşitlikte yeniden); yüksek gelen ilk seçimi yapar. */
function autoRoll(s, random, actions) {
  const r1 = randomRoll(random);
  let r2 = randomRoll(random);
  for (let i = 0; r1 === r2 && i < 10; i += 1) r2 = randomRoll(random);
  // Bozuk/sabit rastgele kaynakta sonsuz döngü olmasın: hâlâ eşitse bir sonraki sayı.
  if (r1 === r2) r2 = (r1 % ROLL_MAX) + 1;
  const firstPickTeam = r1 > r2 ? 1 : 2;
  actions.push({ type: 'persistRolls', team1Roll: r1, team2Roll: r2, firstPickTeam });
  sayLines(actions, [
    `Roll (Lumia attı): ${captainOf(s, 1).name} ${r1} - ${r2} ${captainOf(s, 2).name}`,
    `İlk seçimi ${captainOf(s, firstPickTeam).name} yapar.`,
  ]);
  return startDraft({ ...s, rolls: { 1: r1, 2: r2 }, firstPickTeam }, actions);
}

/** Havuzun mapleri (seçilmiş havuz yoksa boş). */
const poolMaps = (s) => s.pool?.maps ?? [];
const bannedSlots = (s) => s.bans.map((b) => b.slot).filter(Boolean);
const pickedSlots = (s) => s.played.map((p) => p.slot).concat(s.current ? [s.current.slot] : []);
const captainOf = (s, team) => s.players.find((p) => p.team === team && p.captain);

/** Maçı bitirir (sonuç + ELO lobi yöneticisinde), lobiyi kapatır. */
function finishMatch(s, actions, extra) {
  actions.push({ type: 'complete', team1Score: s.score[1], team2Score: s.score[2] });
  const winner = s.score[1] > s.score[2] ? 1 : 2;
  actions.push({
    type: 'say',
    text: `Maç bitti: ${scoreLine(s)}. Kazanan: ${teamName(s, winner)}! ELO Discord'da güncellendi.`,
  });
  actions.push({ type: 'close' }, { type: 'publish' });
  return {
    ...s,
    ...extra,
    phase: 'bitti',
    turn: null,
    timerToken: s.timerToken + 1,
    leaveToken: s.leaveToken + 1,
    note: 'Maç bitti',
  };
}

/** Roll sonrası: ban sırası (önce kaybeden) veya doğrudan pick. Havuz yoksa maç iptal. */
function startDraft(s, actions) {
  if (poolMaps(s).length === 0) {
    actions.push({ type: 'say', text: 'Bu maç için havuz yok; maç iptal (ELO değişmez).' });
    actions.push({ type: 'cancel', reason: 'Sunucuda kullanılabilir havuz yok.' });
    actions.push({ type: 'close' }, { type: 'publish' });
    return { ...s, phase: 'bitti', timerToken: s.timerToken + 1, note: 'Havuz yok' };
  }
  const first = s.firstPickTeam;
  if (!bansEnabled(poolMaps(s))) {
    actions.push({ type: 'say', text: 'Havuz küçük olduğu için ban yok.' });
    return nextPick({ ...s, banQueue: [] }, actions, first);
  }
  return nextBan({ ...s, banQueue: [other(first), first] }, actions);
}

function nextBan(s, actions) {
  const [team, ...rest] = s.banQueue;
  if (team === undefined) return nextPick(s, actions, s.firstPickTeam);
  const options = banOptions(poolMaps(s), bannedSlots(s));
  actions.push({
    type: 'say',
    text: `BAN: ${captainOf(s, team).name} (${DRAFT_TIMEOUT_MS / 1000} sn) | ${slotList(options)}`,
  });
  actions.push({ type: 'publish' });
  return withTimer(
    { ...s, phase: 'ban', turn: team, banQueue: rest, note: `${teamName(s, team)} banlıyor` },
    DRAFT_TIMEOUT_MS,
    actions,
  );
}

/** Sıradaki seçim; 3–3'te havuzda TB varsa TB. */
function nextPick(s, actions, team) {
  const tb = poolMaps(s).find((m) => m.slot === 'TB');
  if (s.score[1] === WIN_SCORE - 1 && s.score[2] === WIN_SCORE - 1 && tb) {
    actions.push({ type: 'say', text: 'TB HYPE!' });
    return startMap({ ...s, turn: null }, actions, { ...tb, pickedBy: null });
  }
  // Bu mapi alınca maçı kazanacak taraf (havuzda TB yoksa 3–3'te iki taraf da).
  const matchPoint = [1, 2].filter((t) => s.score[t] === WIN_SCORE - 1);
  if (matchPoint.length > 0) {
    const names = matchPoint.map((t) => teamName(s, t)).join(' ve ');
    actions.push({ type: 'say', text: `MAÇ PUANI: ${names}!` });
  }
  const options = pickOptions(poolMaps(s), bannedSlots(s), pickedSlots(s));
  actions.push({
    type: 'say',
    text: `PICK: ${captainOf(s, team).name} (${DRAFT_TIMEOUT_MS / 1000} sn) | ${slotList(options)}`,
  });
  actions.push({ type: 'publish' });
  return withTimer(
    { ...s, phase: 'pick', turn: team, note: `${teamName(s, team)} seçiyor` },
    DRAFT_TIMEOUT_MS,
    actions,
  );
}

/** Mapi ve modu koyar; herkes hazır olunca veya süre dolunca başlatılır. */
function startMap(s, actions, map) {
  actions.push({ type: 'say', text: `!mp map ${map.beatmapId} 0` });
  actions.push({ type: 'say', text: `!mp mods ${modsFor(map.slot)}` });
  actions.push({
    type: 'say',
    text: `Sıradaki: ${mapLabel(map)}. Hazır olun; herkes hazır olunca veya ${READY_TIMEOUT_MS / 1000} sn sonra başlar.`,
  });
  actions.push({ type: 'publish' });
  return withTimer(
    {
      ...s,
      phase: 'bekleniyor',
      turn: null,
      current: map,
      mapScores: {},
      settling: false,
      note: `${map.slot} oynanacak`,
    },
    READY_TIMEOUT_MS,
    actions,
  );
}

/** `!mp start` gönderir; bekleyen hazır zamanlayıcısı geçersiz olur. */
function sendStart(s, actions) {
  actions.push({ type: 'say', text: `!mp start ${START_COUNTDOWN_S}` });
  return { ...s, timerToken: s.timerToken + 1 };
}

/** Map bitti: takım toplamları, kazanan, skor satırı; sonraki adım. */
function settleMap(s, actions) {
  const map = s.current;
  const totals = teamTotals(s.players, s.mapScores);
  if (totals[1] === totals[2]) {
    actions.push({
      type: 'say',
      text: `${map.slot} berabere (${formatScore(totals[1])}); map tekrar oynanacak.`,
    });
    return startMap({ ...s, settling: false }, actions, map);
  }
  const winnerTeam = totals[1] > totals[2] ? 1 : 2;
  const score = { ...s.score, [winnerTeam]: s.score[winnerTeam] + 1 };
  const played = [...s.played, { slot: map.slot, pickedBy: map.pickedBy, winnerTeam, totals }];
  const next = { ...s, score, played, current: null, mapScores: {}, settling: false };
  actions.push({
    type: 'say',
    text: `${map.slot}: ${teamName(s, 1)} ${formatScore(totals[1])} - ${formatScore(totals[2])} ${teamName(s, 2)} → ${scoreLine(next)}`,
  });
  if (score[winnerTeam] >= WIN_SCORE) return finishMatch(next, actions);
  // Sıradaki seçimi son seçenin rakibi yapar (TB'den sonra maç zaten biter).
  return nextPick(next, actions, other(map.pickedBy ?? s.firstPickTeam));
}

/** Bu aşamalarda lobiden çıkan oyuncunun dönmek için 3 dakikası vardır. */
const LIVE_PHASES = new Set(['havuz_oylama', 'ban', 'pick', 'bekleniyor', 'oynaniyor']);

/**
 * Lobide olmayan oyuncuların süresini değerlendirir (çıkış, dönüş ve zamanlayıcıda çağrılır).
 * Her oyuncunun süresi kendi çıkışından başlar. Süresi dolan takım, rakip lobideyse hükmen
 * kaybeder; rakip de dışarıdaysa onun süresi beklenir, o da dolarsa maç iptal edilir.
 */
function resolveAbsence(s, now, actions) {
  const absent = s.players.filter((p) => !p.joined);
  if (absent.length === 0) return { ...s, leaveToken: s.leaveToken + 1 };
  const expired = (team) => absent.some((p) => p.team === team && p.leaveDeadline <= now);
  const loser = [1, 2].find((team) => expired(team) && teamPresent(s, other(team)));
  if (loser === undefined && !(expired(1) && expired(2))) {
    const next = Math.min(...absent.map((p) => p.leaveDeadline).filter((at) => at > now));
    const token = s.leaveToken + 1;
    actions.push({ type: 'timer', kind: 'leave', ms: next - now, token });
    return { ...s, leaveToken: token };
  }
  if (loser === undefined) {
    actions.push({ type: 'say', text: 'İki taraf da lobiye dönmedi; maç iptal (ELO değişmez).' });
    actions.push({ type: 'cancel', reason: 'İki taraf da maç sırasında lobiden çıkıp dönmedi.' });
  } else {
    const why = `${teamName(s, loser)} ${formatDuration(REJOIN_TIMEOUT_MS)} içinde dönmedi`;
    return forfeitMatch(s, loser, why, actions);
  }
  return endAbsent(s, actions);
}

/** Takım hükmen kaybeder; nedeni lobiye yazılır, lobi kapanır. */
function forfeitMatch(s, loser, why, actions) {
  actions.push({
    type: 'say',
    text: `${why}, hükmen mağlup. Kazanan: ${teamName(s, other(loser))}!`,
  });
  actions.push({ type: 'forfeit', winnerTeam: other(loser) });
  return endAbsent(s, actions);
}

/** Oyuncu eksikliğiyle biten maç: lobi kapanır, zamanlayıcılar geçersiz olur. */
function endAbsent(s, actions) {
  actions.push({ type: 'close' }, { type: 'publish' });
  return {
    ...s,
    phase: 'bitti',
    turn: null,
    timerToken: s.timerToken + 1,
    leaveToken: s.leaveToken + 1,
    note: 'Oyuncu lobide değil',
  };
}

/**
 * Maçtaki bir oyuncu lobiden çıktı. Map oynanırken (rakip lobideyse) takımı hemen hükmen
 * kaybeder; diğer aşamalarda lobiye dönmesi için kalan süre yazılır.
 */
function playerLeft(s, player, now, actions) {
  const live = LIVE_PHASES.has(s.phase);
  const deadline = live ? now + REJOIN_TIMEOUT_MS : s.joinDeadline;
  const next = {
    ...s,
    players: s.players.map((p) =>
      p === player ? { ...p, joined: false, leaveDeadline: live ? deadline : null } : p,
    ),
  };
  if (s.phase === 'oynaniyor' && !s.settling && teamPresent(s, other(player.team))) {
    return forfeitMatch(next, player.team, `${player.name} map oynanırken lobiden çıktı`, actions);
  }
  const who = s.mode === '2v2' ? 'takımı hükmen' : 'hükmen';
  actions.push({
    type: 'say',
    text: `${player.name} lobiden çıktı; ${formatDuration(deadline - now)} içinde dönmezse ${who} mağlup sayılacak.`,
  });
  actions.push({ type: 'publish' });
  return live ? resolveAbsence(next, now, actions) : next;
}

/** Katılma süresi doldu: hükmen veya iptal. */
function joinTimedOut(s, actions) {
  const present1 = teamPresent(s, 1);
  const present2 = teamPresent(s, 2);
  if (!present1 && !present2) {
    actions.push({
      type: 'say',
      text: 'İki taraf da zamanında gelmedi; maç iptal (ELO değişmez).',
    });
    actions.push({ type: 'cancel', reason: 'İki taraf da 3 dakika içinde lobiye gelmedi.' });
  } else {
    const winnerTeam = present1 ? 1 : 2;
    actions.push({ type: 'say', text: 'Rakip zamanında gelmedi; maç hükmen sonuçlandı.' });
    actions.push({ type: 'forfeit', winnerTeam });
  }
  actions.push({ type: 'close' }, { type: 'publish' });
  return { ...s, phase: 'bitti', timerToken: s.timerToken + 1, note: 'Katılma süresi doldu' };
}

/** Geçerli ban veya pick'i uygular. */
function applyDraft(s, actions, map) {
  if (s.phase === 'ban') {
    actions.push({ type: 'say', text: `${teamName(s, s.turn)} banladı: ${map.slot}` });
    return nextBan({ ...s, bans: [...s.bans, { team: s.turn, slot: map.slot }] }, actions);
  }
  actions.push({ type: 'say', text: `${teamName(s, s.turn)} seçti: ${map.slot}` });
  return startMap(s, actions, { ...map, pickedBy: s.turn });
}

/**
 * @param {LobbyState} state
 * @param {LobbyEvent} event
 * @param {() => number} [random] 0 ≤ x < 1
 * @param {number} [now] Şu an (ms)
 * @returns {{ state: LobbyState, actions: LobbyAction[] }}
 */
export function step(state, event, random = Math.random, now = Date.now()) {
  /** @type {LobbyAction[]} */
  const actions = [];
  let s = state;
  if (s.phase === 'bitti') return { state: s, actions };

  switch (event.type) {
    case 'created': {
      if (s.phase !== 'olusturuluyor') break;
      const size = s.players.length;
      actions.push({ type: 'persistLobby', lobbyId: event.lobbyId });
      // !mp set <takım modu> <skor modu> <slot>: 0 HeadToHead / 2 TeamVs, 3 ScoreV2.
      actions.push({ type: 'say', text: `!mp set ${s.mode === '2v2' ? 2 : 0} 3 ${size}` });
      for (const p of s.players) actions.push({ type: 'say', text: `!mp invite ${p.key}` });
      actions.push({
        type: 'say',
        text: `Lumia maç #${s.matchId}: ${JOIN_TIMEOUT_MS / 60_000} dakika içinde lobiye katılın; gelmeyen taraf hükmen mağlup sayılır.`,
      });
      actions.push({ type: 'publish' });
      s = withTimer(
        {
          ...s,
          phase: 'katilma',
          lobbyId: event.lobbyId,
          joinDeadline: now + JOIN_TIMEOUT_MS,
          note: 'Oyuncular bekleniyor',
        },
        JOIN_TIMEOUT_MS,
        actions,
      );
      break;
    }

    case 'bancho': {
      const b = event.event;
      if (b.type === 'closed') {
        // Lobi Lumia dışında kapandı (ör. Bancho): maç sonuçlanamaz, iptal edilir.
        actions.push({ type: 'cancel', reason: 'osu! lobisi maç bitmeden kapandı.' });
        actions.push({ type: 'release' }, { type: 'publish' });
        s = { ...s, phase: 'bitti', timerToken: s.timerToken + 1, note: 'Lobi kapandı' };
        break;
      }
      if ((b.type === 'joined' || b.type === 'left') && s.phase !== 'olusturuluyor') {
        const player = playerByName(s, b.name);
        if (!player) break; // maçta olmayan biri: yok sayılır
        if (b.type === 'left') {
          if (player.joined) s = playerLeft(s, player, now, actions);
          break;
        }
        const returned = !player.joined;
        s = {
          ...s,
          players: s.players.map((p) =>
            p === player ? { ...p, joined: true, leaveDeadline: null } : p,
          ),
        };
        if (s.mode === '2v2') {
          actions.push({ type: 'say', text: `!mp team ${player.key} ${TEAM_COLORS[player.team]}` });
        }
        const missing = s.players.filter((p) => !p.joined).map((p) => p.name);
        if (s.phase === 'katilma') {
          actions.push({ type: 'publish' });
          if (missing.length === 0) s = startVoting(s, random, actions);
        } else if (LIVE_PHASES.has(s.phase) && returned) {
          const status = missing.length === 0 ? 'devam' : `beklenen: ${missing.join(', ')}`;
          actions.push({ type: 'say', text: `${player.name} döndü, ${status}.` });
          actions.push({ type: 'publish' });
          s = resolveAbsence(s, now, actions);
        }
        break;
      }
      if (b.type === 'allReady' && s.phase === 'bekleniyor') {
        s = sendStart(s, actions);
        break;
      }
      if (b.type === 'matchStarted' && s.phase === 'bekleniyor') {
        s = {
          ...s,
          phase: 'oynaniyor',
          timerToken: s.timerToken + 1,
          mapScores: {},
          note: `${s.current.slot} oynanıyor`,
        };
        actions.push({ type: 'publish' });
        break;
      }
      if (b.type === 'playerFinished' && s.phase === 'oynaniyor') {
        const player = playerByName(s, b.name);
        if (!player) break; // maçta olmayan birinin skoru sayılmaz
        s = { ...s, mapScores: { ...s.mapScores, [player.key]: b.score } };
        break;
      }
      if (b.type === 'matchFinished' && s.phase === 'oynaniyor' && !s.settling) {
        s = withTimer({ ...s, settling: true }, SETTLE_MS, actions);
        break;
      }
      if (b.type === 'aborted' && (s.phase === 'oynaniyor' || s.phase === 'bekleniyor')) {
        actions.push({ type: 'say', text: `${s.current.slot} durduruldu; map tekrar oynanacak.` });
        s = startMap(s, actions, s.current);
        break;
      }
      break;
    }

    case 'chat': {
      const player = playerByName(s, event.from);
      if (!player?.captain) break; // maçta olmayan veya kaptan olmayan: yok sayılır
      const text = String(event.text ?? '').trim();
      if (s.phase === 'havuz_oylama') {
        const match = /^([1-9])$/.exec(text);
        const index = match ? Number(match[1]) - 1 : -1;
        if (index < 0 || index >= s.choices.length) break;
        s = { ...s, votes: { ...s.votes, [player.team]: index } };
        actions.push({ type: 'publish' });
        if (s.votes[1] !== null && s.votes[2] !== null) s = finishVoting(s, random, actions);
      } else if ((s.phase === 'ban' || s.phase === 'pick') && player.team === s.turn) {
        const command = parseDraftCommand(text);
        if (!command) break;
        if (command.kind && command.kind !== s.phase) {
          actions.push({
            type: 'say',
            text: `Şu an ${s.phase} sırası; yalnızca mapi yaz, ör. NM1`,
          });
          break;
        }
        const options =
          s.phase === 'ban'
            ? banOptions(poolMaps(s), bannedSlots(s))
            : pickOptions(poolMaps(s), bannedSlots(s), pickedSlots(s));
        const map = options.find((m) => m.slot === command.slot);
        if (!map) {
          actions.push({
            type: 'say',
            text: `${command.slot} seçilemez | ${slotList(options)}`,
          });
          break;
        }
        s = applyDraft(s, actions, map);
      }
      break;
    }

    case 'timeout': {
      if (event.kind === 'leave') {
        if (event.token === s.leaveToken) s = resolveAbsence(s, now, actions);
        break;
      }
      if (event.token !== s.timerToken) break; // eski zamanlayıcı
      if (s.phase === 'ban') {
        actions.push({
          type: 'say',
          text: `${teamName(s, s.turn)} süre içinde banlamadı; ban atlandı.`,
        });
        s = nextBan({ ...s, bans: [...s.bans, { team: s.turn, slot: null }] }, actions);
      } else if (s.phase === 'pick') {
        const options = pickOptions(poolMaps(s), bannedSlots(s), pickedSlots(s));
        const map = options[randomIndex(random, options.length)];
        actions.push({
          type: 'say',
          text: `${teamName(s, s.turn)} süre içinde seçmedi; Lumia rastgele seçti.`,
        });
        s = applyDraft(s, actions, map);
      } else if (s.phase === 'bekleniyor') {
        s = sendStart(s, actions);
      } else if (s.phase === 'oynaniyor' && s.settling) {
        s = settleMap(s, actions);
      } else if (s.phase === 'katilma') {
        s = joinTimedOut(s, actions);
      } else if (s.phase === 'havuz_oylama') {
        s = finishVoting(s, random, actions);
      }
      break;
    }

    default:
  }
  return { state: s, actions };
}
