/**
 * Tek eleme eşleşme ağacı — saf fonksiyonlar (veritabanından ve Discord'dan bağımsız).
 *
 * Akış: `seedParticipants` (seribaşı sırası) → `generateBracket` (tüm turların maçları).
 * Çıktı doğrudan `transactions.startTournament` girdisidir; orada yapı ayrıca denetlenir.
 */

/**
 * @typedef {object} SeedCandidate
 * @property {number} playerId
 * @property {number} elo Bu sunucudaki ELO (kaydı yoksa başlangıç değeri)
 * @property {number | null} [osuRank] Güncel osu! rank'ı
 * @property {number | null} [osuRankAtJoin] Katılırken alınan osu! rank'ı
 * @property {string} [joinedAt]
 */

/** @typedef {import('../db/transactions.js').BracketMatch} BracketMatch */

/** Boş rank'lar sona: küçük rank (daha iyi) önce. */
const byRank = (a, b) => (a ?? Number.POSITIVE_INFINITY) - (b ?? Number.POSITIVE_INFINITY);

/**
 * Seribaşı sırası: ELO (yüksekten düşüğe) → güncel osu! rank'ı → katılırken alınan rank →
 * katılma zamanı → oyuncu kimliği. Son iki ölçüt sırayı her çalıştırmada aynı yapar.
 * @param {SeedCandidate[]} candidates
 * @returns {{ playerId: number, seed: number }[]} seed 1 en güçlü oyuncu
 */
export function seedParticipants(candidates) {
  return [...candidates]
    .sort(
      (a, b) =>
        b.elo - a.elo ||
        byRank(a.osuRank, b.osuRank) ||
        byRank(a.osuRankAtJoin, b.osuRankAtJoin) ||
        (a.joinedAt ?? '').localeCompare(b.joinedAt ?? '') ||
        a.playerId - b.playerId,
    )
    .map((c, i) => ({ playerId: c.playerId, seed: i + 1 }));
}

/**
 * En az `n` olan en küçük 2'nin kuvveti (n ≥ 2).
 * @param {number} n
 */
export function bracketSize(n) {
  if (!Number.isInteger(n) || n < 2) throw new RangeError('Ağaç en az 2 katılımcı gerektirir');
  let size = 2;
  while (size < n) size *= 2;
  return size;
}

/**
 * Standart seribaşı yerleşimi: 1. turda yan yana gelen seribaşı çiftleri.
 * 8 için: 1,8, 4,5, 2,7, 3,6 → (1–8), (4–5), (2–7), (3–6). 1 ve 2 ancak finalde karşılaşır.
 * @param {number} size 2'nin kuvveti
 * @returns {number[]}
 */
export function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const next = order.length * 2 + 1;
    order = order.flatMap((s) => [s, next - s]);
  }
  return order;
}

/**
 * Tüm turların maçlarını üretir. Eksik yerler bay olur; baylar en üst seribaşlarına düşer
 * (seribaşı > katılımcı sayısı olan yer boş kalır ve rakibi tur atlar).
 * İleri tur maçları boş oluşturulur; oyuncular sonuç geldikçe yerleştirilir.
 * @param {{ playerId: number, seed: number }[]} seeds `seedParticipants` çıktısı
 * @returns {BracketMatch[]}
 */
export function generateBracket(seeds) {
  const count = seeds.length;
  const size = bracketSize(count);
  const bySeed = new Map(seeds.map((s) => [s.seed, s.playerId]));
  if (bySeed.size !== count || ![...bySeed.keys()].every((s) => s >= 1 && s <= count)) {
    throw new Error('Seribaşları 1..n arasında ve benzersiz olmalı');
  }

  const order = seedOrder(size);
  const rounds = Math.log2(size);
  /** @type {BracketMatch[]} */
  const matches = [];
  for (let position = 1; position <= size / 2; position++) {
    const player1Id = bySeed.get(order[2 * position - 2]) ?? null;
    const player2Id = bySeed.get(order[2 * position - 1]) ?? null;
    const bye = player1Id === null || player2Id === null;
    matches.push({ round: 1, position, player1Id, player2Id, ...(bye ? { bye: true } : {}) });
  }
  for (let round = 2; round <= rounds; round++) {
    for (let position = 1; position <= 2 ** (rounds - round); position++) {
      matches.push({ round, position, player1Id: null, player2Id: null });
    }
  }
  return matches;
}

/**
 * Tur başlığı: "Final", "Yarı Final", "Çeyrek Final", "Son 16", aksi hâlde "1. Tur".
 * @param {number} round
 * @param {number} rounds Toplam tur sayısı
 */
export function roundName(round, rounds) {
  const remaining = rounds - round;
  if (remaining === 0) return 'Final';
  if (remaining === 1) return 'Yarı Final';
  if (remaining === 2) return 'Çeyrek Final';
  if (remaining === 3) return 'Son 16';
  return `${round}. Tur`;
}
