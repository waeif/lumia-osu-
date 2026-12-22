/**
 * Eşleştirme (Faz 7, RomAI mantığı) — saf fonksiyonlar; zaman dışarıdan verilir, veritabanına ve
 * Discord'a dokunmaz. Kuyruk servisi her taramada bu fonksiyonları çağırır.
 *
 * Kurallar:
 * - Aralık: ELO farkı ≤ 100 ise eşleşir; her 30 sn beklemede +25 genişler, en fazla 300.
 *   İki oyuncudan **uzun bekleyenin** aralığı geçerlidir (beklemek ona fayda sağlasın).
 * - 1v1: ELO'ya göre sıralı listede yakın komşular denenir → O(n log n).
 * - 2v2: tek gelen oyunculardan takım kurulur (takım içi fark ≤ 200); takım ortalamaları 1v1
 *   aralık kuralıyla eşleşir. Dört kişilik pencerede en dengeli bölünme seçilir.
 * - Son maçtaki rakiple hemen tekrar eşleşilmez.
 * - Öncelik: en uzun bekleyenler önce eşleşir.
 */

export const BASE_RANGE = 100;
export const RANGE_STEP = 25;
export const RANGE_STEP_MS = 30_000;
export const MAX_RANGE = 300;
/** 2v2: aynı takımdaki iki oyuncunun en büyük ELO farkı. */
export const MAX_TEAM_SPREAD = 200;
/** 1v1'de sıralı listede kaç komşuya bakılır (tekrar eşleşme engeli komşuyu eleyebilir). */
const NEIGHBOR_WINDOW = 3;

/**
 * @typedef {object} QueueEntry
 * @property {number} playerId
 * @property {number} elo Kuyruğa girdiği moddaki güncel ELO
 * @property {number} joinedAt Kuyruğa girdiği an (ms)
 * @property {readonly number[]} [lastOpponentIds] Son maçtaki rakipleri
 */

/**
 * @typedef {object} ProposedMatch
 * @property {[number[], number[]]} teams İki takımın oyuncu kimlikleri
 * @property {number} eloGap Takım ortalamaları arasındaki fark (yuvarlanmış)
 */

/**
 * Bekleme süresine göre kabul edilen ELO farkı.
 * @param {number} waitMs
 * @returns {number} 100…300
 */
export function searchRange(waitMs) {
  const steps = Math.floor(Math.max(0, waitMs) / RANGE_STEP_MS);
  return Math.min(MAX_RANGE, BASE_RANGE + steps * RANGE_STEP);
}

/**
 * Bir sonraki genişlemeye kalan süre (aralık zaten en büyükse null).
 * @param {number} waitMs
 * @returns {number | null} ms
 */
export function msUntilNextWidening(waitMs) {
  if (searchRange(waitMs) >= MAX_RANGE) return null;
  return RANGE_STEP_MS - (Math.max(0, waitMs) % RANGE_STEP_MS);
}

/**
 * İki oyuncu az önce karşılaştı mı (iki yönden de bakılır).
 * @param {QueueEntry} a
 * @param {QueueEntry} b
 */
export function areRecentOpponents(a, b) {
  return (
    (a.lastOpponentIds?.includes(b.playerId) ?? false) ||
    (b.lastOpponentIds?.includes(a.playerId) ?? false)
  );
}

/**
 * Bir grubun kabul ettiği aralık: en uzun bekleyenin aralığı.
 * @param {QueueEntry[]} entries
 * @param {number} now
 */
function groupRange(entries, now) {
  return searchRange(now - Math.min(...entries.map((e) => e.joinedAt)));
}

/** @param {QueueEntry[]} entries */
const oldestJoin = (entries) => Math.min(...entries.map((e) => e.joinedAt));

/** @param {QueueEntry[]} team */
const average = (team) => team.reduce((sum, e) => sum + e.elo, 0) / team.length;

/**
 * ELO'ya göre sıralar (eşitlikte önce gelen önce) — taramanın O(n log n) kısmı.
 * @param {readonly QueueEntry[]} entries
 */
function sortByElo(entries) {
  return [...entries].sort(
    (a, b) => a.elo - b.elo || a.joinedAt - b.joinedAt || a.playerId - b.playerId,
  );
}

/**
 * Adaylardan en uzun bekleyen önce, sonra en yakın ELO önce olacak şekilde çakışmayanları seçer.
 * @template {{ members: QueueEntry[], gap: number, since: number }} C
 * @param {C[]} candidates
 * @returns {C[]}
 */
function pickGreedy(candidates) {
  candidates.sort((a, b) => a.since - b.since || a.gap - b.gap);
  const used = new Set();
  const picked = [];
  for (const candidate of candidates) {
    if (candidate.members.some((m) => used.has(m.playerId))) continue;
    candidate.members.forEach((m) => used.add(m.playerId));
    picked.push(candidate);
  }
  return picked;
}

/**
 * 1v1 kuyruğundan eşleşmeleri çıkarır.
 * @param {readonly QueueEntry[]} entries
 * @param {number} now ms
 * @returns {ProposedMatch[]}
 */
export function match1v1(entries, now) {
  const sorted = sortByElo(entries);
  const candidates = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < Math.min(sorted.length, i + 1 + NEIGHBOR_WINDOW); j++) {
      const a = sorted[i];
      const b = sorted[j];
      const gap = b.elo - a.elo;
      if (gap > groupRange([a, b], now) || areRecentOpponents(a, b)) continue;
      candidates.push({ members: [a, b], gap, since: oldestJoin([a, b]) });
    }
  }
  return pickGreedy(candidates).map(({ members: [a, b], gap }) => {
    // Önce gelen 1. takım (duyuruda kuyruğa ilk giren önce görünür).
    const [first, second] = a.joinedAt <= b.joinedAt ? [a, b] : [b, a];
    return { teams: [[first.playerId], [second.playerId]], eloGap: gap };
  });
}

/**
 * Dört oyuncuyu iki takıma bölmenin geçerli yollarından en dengelisini seçer.
 * Geçerli: takım içi fark ≤ 200, ortalama farkı aralık içinde, rakipler az önce karşılaşmamış.
 * @param {QueueEntry[]} four ELO'ya göre sıralı dört oyuncu
 * @param {number} range
 * @returns {{ teams: [QueueEntry[], QueueEntry[]], gap: number } | null}
 */
export function bestTeamSplit(four, range) {
  const [a, b, c, d] = four;
  /** @type {[QueueEntry[], QueueEntry[]][]} */
  const splits = [
    [
      [a, d],
      [b, c],
    ],
    [
      [a, c],
      [b, d],
    ],
    [
      [a, b],
      [c, d],
    ],
  ];
  let best = null;
  for (const [t1, t2] of splits) {
    const spread = (team) => Math.abs(team[0].elo - team[1].elo);
    if (spread(t1) > MAX_TEAM_SPREAD || spread(t2) > MAX_TEAM_SPREAD) continue;
    const gap = Math.abs(average(t1) - average(t2));
    if (gap > range) continue;
    if (t1.some((x) => t2.some((y) => areRecentOpponents(x, y)))) continue;
    if (!best || gap < best.gap) best = { teams: [t1, t2], gap };
  }
  return best;
}

/**
 * 2v2 kuyruğundan (tek gelen oyuncular) dengeli takımlarla eşleşmeleri çıkarır.
 * ELO'ya göre sıralı listede ardışık dörtlü pencereler denenir.
 * @param {readonly QueueEntry[]} entries
 * @param {number} now ms
 * @returns {ProposedMatch[]}
 */
export function match2v2(entries, now) {
  const sorted = sortByElo(entries);
  const candidates = [];
  for (let i = 0; i + 4 <= sorted.length; i++) {
    const four = sorted.slice(i, i + 4);
    const split = bestTeamSplit(four, groupRange(four, now));
    if (split) candidates.push({ members: four, gap: split.gap, since: oldestJoin(four), split });
  }
  return pickGreedy(candidates).map(({ split }) => {
    // Takım içinde yüksek ELO önce; kuyruğa ilk gireni içeren takım 1. takım.
    const ordered = split.teams.map((team) => [...team].sort((x, y) => y.elo - x.elo));
    if (oldestJoin(ordered[1]) < oldestJoin(ordered[0])) ordered.reverse();
    return {
      teams: [ordered[0].map((e) => e.playerId), ordered[1].map((e) => e.playerId)],
      eloGap: Math.round(split.gap),
    };
  });
}

/**
 * Moda göre doğru eşleştiriciyi çağırır.
 * @param {'1v1' | '2v2'} mode
 * @param {readonly QueueEntry[]} entries
 * @param {number} now
 * @returns {ProposedMatch[]}
 */
export function findMatches(mode, entries, now) {
  if (mode === '1v1') return match1v1(entries, now);
  if (mode === '2v2') return match2v2(entries, now);
  throw new Error(`Geçersiz mod: "${mode}"`);
}
