/**
 * osu! lobi akışı — **saf durum makinesi** (Faz 8). IRC, veritabanı, Discord ve saat yoktur:
 * `step(durum, olay, random)` yeni durumu ve yapılacak işleri (`actions`) döndürür; işleri
 * `lobbyManager` uygular. Rastgelelik dışarıdan verilir, testler deterministiktir.
 *
 * Akış: olusturuluyor → katilma (3 dk) → havuz_oylama (60 sn) → roll (60 sn) → hazir
 *   - Katılma süresi dolunca: eksik takım hükmen kaybeder; iki takım da eksikse maç iptal.
 *   - Oylama: iki kaptan numara yazar; aynıysa o havuz, farklıysa ikisinden biri rastgele.
 *     Süre dolarsa oy veren tek kaptanın havuzu; kimse oy vermezse seçeneklerden biri rastgele.
 *   - Roll: kaptan önce `!roll` yazar, BanchoBot'un "X rolls N point(s)" sonucu okunur (yalnızca
 *     1–100; `!roll 1000` ile hile yapılamaz). Eşitlikte tekrar. Süre dolarsa eksik roll bot
 *     adına rastgele atılır. Yüksek atan takım ilk seçimi yapar. Ban/pick Faz 9'da.
 *   - Lobide yalnızca maçtaki kaptanların numarası/roll'u sayılır; başkalarınınki yok sayılır.
 */
import { userKey } from './banchoParser.js';
import { nearestPools } from './mapPoolService.js';

export const JOIN_TIMEOUT_MS = 3 * 60_000;
export const VOTE_TIMEOUT_MS = 60_000;
export const ROLL_TIMEOUT_MS = 60_000;
/** Oylamaya çıkan havuz sayısı (yol haritası: 3–6). */
export const POOL_CHOICES = 4;
export const ROLL_MAX = 100;

/** Takım renkleri (2v2, TeamVs): 1. takım kırmızı, 2. takım mavi. */
export const TEAM_COLORS = Object.freeze({ 1: 'red', 2: 'blue' });

/**
 * @typedef {'olusturuluyor' | 'katilma' | 'havuz_oylama' | 'roll' | 'hazir' | 'bitti'} LobbyPhase
 *
 * @typedef {object} LobbyPlayer
 * @property {number} playerId
 * @property {string} name osu! adı (lobide gösterilen)
 * @property {string} key Karşılaştırma anahtarı (`userKey`)
 * @property {1 | 2} team
 * @property {boolean} captain Takımın en yüksek ELO'lu oyuncusu (oy verir, roll atar)
 * @property {boolean} joined
 *
 * @typedef {{ id: number, name: string, elo: number }} PoolChoice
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
 * @property {{ 1: boolean, 2: boolean }} rollRequested Kaptan `!roll` yazdı mı
 * @property {1 | 2 | null} firstPickTeam
 * @property {number} timerToken Son kurulan zamanlayıcının kimliği (eskiler yok sayılır)
 * @property {string | null} note Son olayın kısa açıklaması (Discord mesajı için)
 *
 * @typedef {{ type: 'say', text: string }
 *   | { type: 'timer', ms: number, token: number }
 *   | { type: 'persistLobby', lobbyId: number }
 *   | { type: 'persistPool', poolId: number | null }
 *   | { type: 'persistRolls', team1Roll: number, team2Roll: number, firstPickTeam: 1 | 2 }
 *   | { type: 'forfeit', winnerTeam: 1 | 2 }
 *   | { type: 'cancel', reason: string }
 *   | { type: 'close' }
 *   | { type: 'release' }
 *   | { type: 'publish' }} LobbyAction
 *
 * @typedef {{ type: 'created', lobbyId: number }
 *   | { type: 'bancho', event: import('./banchoParser.js').BanchoEvent }
 *   | { type: 'chat', from: string, text: string }
 *   | { type: 'timeout', token: number }} LobbyEvent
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
 * @param {PoolChoice[]} input.pools Sunucunun havuzları (`listForMatching`)
 * @returns {LobbyState}
 */
export function createLobbyState({ match, pools }) {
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
    })),
    votes: { 1: null, 2: null },
    pool: null,
    rolls: { 1: null, 2: null },
    rollRequested: { 1: false, 2: false },
    firstPickTeam: null,
    timerToken: 0,
    note: null,
  };
}

/** @param {() => number} random @param {number} n @returns {number} 0 … n-1 */
const randomIndex = (random, n) => Math.min(n - 1, Math.floor(random() * n));
/** @param {() => number} random @returns {number} 1 … 100 */
const randomRoll = (random) => 1 + randomIndex(random, ROLL_MAX);

/** @param {LobbyState} s @param {string} name */
const playerByName = (s, name) => s.players.find((p) => p.key === userKey(name));

/** Takımın tüm oyuncuları lobide mi? */
const teamPresent = (s, team) => s.players.filter((p) => p.team === team).every((p) => p.joined);

/** Yeni zamanlayıcı: eski zamanlayıcıların olayları artık yok sayılır. */
function withTimer(s, ms, actions) {
  const token = s.timerToken + 1;
  actions.push({ type: 'timer', ms, token });
  return { ...s, timerToken: token };
}

/** Oylamaya veya (havuz yoksa / tek havuzsa) doğrudan roll'a geçer. */
function startVoting(s, actions) {
  if (s.choices.length <= 1) {
    const pool = s.choices[0] ?? null;
    actions.push({
      type: 'say',
      text: pool
        ? `Herkes geldi. Havuz: ${pool.name} (ELO ${pool.elo}).`
        : 'Herkes geldi. Bu sunucuda havuz yok; mapleri kendiniz seçin.',
    });
    if (pool) actions.push({ type: 'persistPool', poolId: pool.id });
    return startRoll({ ...s, pool, note: pool ? 'Tek havuz seçildi' : 'Havuz yok' }, actions);
  }
  actions.push({
    type: 'say',
    text: `Herkes geldi. Kaptanlar havuz numarası yazsın (${VOTE_TIMEOUT_MS / 1000} sn): ${s.choices
      .map((p, i) => `${i + 1}) ${p.name} [${p.elo}]`)
      .join(' · ')}`,
  });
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
  return startRoll({ ...s, pool, note: `Havuz seçildi: ${how}` }, actions);
}

function startRoll(s, actions) {
  actions.push({
    type: 'say',
    text: `Kaptanlar !roll yazsın (${ROLL_TIMEOUT_MS / 1000} sn). Yüksek atan ilk seçimi yapar.`,
  });
  actions.push({ type: 'publish' });
  return withTimer(
    {
      ...s,
      phase: 'roll',
      rolls: { 1: null, 2: null },
      rollRequested: { 1: false, 2: false },
    },
    ROLL_TIMEOUT_MS,
    actions,
  );
}

/** İki roll da varsa sonuçlandırır; eşitlikte yeniden roll ister. */
function settleRolls(s, actions) {
  const r1 = s.rolls[1];
  const r2 = s.rolls[2];
  if (r1 === null || r2 === null) return s;
  if (r1 === r2) {
    actions.push({ type: 'say', text: `Berabere (${r1}). Kaptanlar tekrar !roll yazsın.` });
    return startRoll({ ...s, note: `Roll berabere (${r1})` }, actions);
  }
  const firstPickTeam = r1 > r2 ? 1 : 2;
  const winner = s.players.find((p) => p.team === firstPickTeam && p.captain);
  actions.push({ type: 'persistRolls', team1Roll: r1, team2Roll: r2, firstPickTeam });
  actions.push({
    type: 'say',
    text: `Roll: ${r1} - ${r2}. İlk seçimi ${winner.name} yapar. Maçı oynayın; sonucu Discord'da /mac sonuc ile bildirin.`,
  });
  actions.push({ type: 'publish' });
  return {
    ...s,
    phase: 'hazir',
    firstPickTeam,
    timerToken: s.timerToken + 1, // bekleyen roll zamanlayıcısı geçersiz
    note: 'Roll tamamlandı',
  };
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

/**
 * @param {LobbyState} state
 * @param {LobbyEvent} event
 * @param {() => number} [random] 0 ≤ x < 1
 * @returns {{ state: LobbyState, actions: LobbyAction[] }}
 */
export function step(state, event, random = Math.random) {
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
        text: `Lumia maç #${s.matchId}: ${JOIN_TIMEOUT_MS / 60_000} dakika içinde lobiye katılın; gelmeyen taraf hükmen kaybeder.`,
      });
      actions.push({ type: 'publish' });
      s = withTimer(
        { ...s, phase: 'katilma', lobbyId: event.lobbyId, note: 'Oyuncular bekleniyor' },
        JOIN_TIMEOUT_MS,
        actions,
      );
      break;
    }

    case 'bancho': {
      const b = event.event;
      if (b.type === 'closed') {
        actions.push({ type: 'release' }, { type: 'publish' });
        s = { ...s, phase: 'bitti', timerToken: s.timerToken + 1, note: 'Lobi kapandı' };
        break;
      }
      if ((b.type === 'joined' || b.type === 'left') && s.phase !== 'olusturuluyor') {
        const player = playerByName(s, b.name);
        if (!player) break; // maçta olmayan biri: yok sayılır
        const joined = b.type === 'joined';
        s = {
          ...s,
          players: s.players.map((p) => (p === player ? { ...p, joined } : p)),
        };
        if (!joined) break;
        if (s.mode === '2v2') {
          actions.push({ type: 'say', text: `!mp team ${player.key} ${TEAM_COLORS[player.team]}` });
        }
        if (s.phase === 'katilma') {
          actions.push({ type: 'publish' });
          if (s.players.every((p) => p.joined)) s = startVoting(s, actions);
        }
        break;
      }
      if (b.type === 'roll' && s.phase === 'roll') {
        const player = playerByName(s, b.name);
        if (!player?.captain) break;
        const team = player.team;
        // Yalnızca kaptanın kendi `!roll` (1–100) isteğinin sonucu; ilk roll sayılır.
        if (!s.rollRequested[team] || s.rolls[team] !== null) break;
        if (!Number.isInteger(b.value) || b.value < 1 || b.value > ROLL_MAX) break;
        s = { ...s, rolls: { ...s.rolls, [team]: b.value } };
        actions.push({ type: 'publish' });
        s = settleRolls(s, actions);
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
      } else if (s.phase === 'roll' && /^!roll(?:\s+100)?$/i.test(text)) {
        s = { ...s, rollRequested: { ...s.rollRequested, [player.team]: true } };
      }
      break;
    }

    case 'timeout': {
      if (event.token !== s.timerToken) break; // eski zamanlayıcı
      if (s.phase === 'katilma') {
        s = joinTimedOut(s, actions);
      } else if (s.phase === 'havuz_oylama') {
        s = finishVoting(s, random, actions);
      } else if (s.phase === 'roll') {
        const rolls = { ...s.rolls };
        const missing = /** @type {(1 | 2)[]} */ ([1, 2]).filter((team) => rolls[team] === null);
        for (const team of missing) rolls[team] = randomRoll(random);
        // Süre dolduysa eşitlikte bekleme olmaz: farklı çıkana kadar bot adına yeniden atılır
        // (oyuncunun kendi attığı roll değişmez).
        while (rolls[1] === rolls[2]) rolls[missing.at(-1)] = randomRoll(random);
        for (const team of missing) {
          const captain = s.players.find((p) => p.team === team && p.captain);
          actions.push({ type: 'say', text: `${captain.name} adına Lumia attı: ${rolls[team]}` });
        }
        s = settleRolls({ ...s, rolls }, actions);
      }
      break;
    }

    default:
  }
  return { state: s, actions };
}
