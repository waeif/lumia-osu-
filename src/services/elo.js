/**
 * ELO hesabı (Faz 7) — saf fonksiyonlar; veritabanına ve Discord'a dokunmaz.
 * Kurallar sade dille: docs/puanlama.md
 *
 * - Beklenen skor: E = 1 / (1 + 10^((Rakip − Oyuncu) / 400))
 * - Yeni puan: R' = R + K × (S − E), tam sayıya yuvarlanır, taban 100
 * - K = 32; oyuncunun o moddaki ilk 10 maçında K = 40
 * - Takım maçı (2v2): rakip puanı karşı takımın ortalaması; her oyuncu kendi puanı ve kendi K'sı ile
 */
import { ELO_FLOOR } from '../db/repositories/ratingRepository.js';

/** Normal K katsayısı. */
export const K_FACTOR = 32;
/** Yeni oyuncunun K katsayısı (puanı doğru yerine daha hızlı oturur). */
export const K_FACTOR_NEW = 40;
/** Bu kadar maçtan az oynamış oyuncu "yeni" sayılır. */
export const NEW_PLAYER_MATCHES = 10;

/**
 * @typedef {object} RatedPlayer
 * @property {number} playerId
 * @property {number} elo Güncel ELO (bu moddaki)
 * @property {number} matchesPlayed Bu moddaki maç sayısı (K seçimi için)
 */

/**
 * @typedef {object} EloResult
 * @property {number} playerId
 * @property {1 | 2} team
 * @property {'win' | 'loss'} outcome
 * @property {number} eloBefore
 * @property {number} eloAfter
 * @property {number} delta
 */

/**
 * Oyuncunun rakibe karşı kazanma olasılığı (0–1).
 * @param {number} rating
 * @param {number} opponentRating
 * @returns {number}
 */
export function expectedScore(rating, opponentRating) {
  return 1 / (1 + 10 ** ((opponentRating - rating) / 400));
}

/**
 * @param {number} matchesPlayed Bu moddaki oynanmış maç sayısı (bu maç hariç)
 * @returns {number}
 */
export function kFactor(matchesPlayed) {
  return matchesPlayed < NEW_PLAYER_MATCHES ? K_FACTOR_NEW : K_FACTOR;
}

/**
 * Tek oyuncunun yeni puanı.
 * @param {object} input
 * @param {number} input.rating
 * @param {number} input.opponentRating Rakip (takımda: karşı takımın ortalaması)
 * @param {0 | 1} input.score 1 = kazandı, 0 = kaybetti
 * @param {number} input.k
 * @returns {number} Tam sayı, en az ELO_FLOOR
 */
export function newRating({ rating, opponentRating, score, k }) {
  const next = Math.round(rating + k * (score - expectedScore(rating, opponentRating)));
  return Math.max(ELO_FLOOR, next);
}

/** @param {RatedPlayer[]} team */
const average = (team) => team.reduce((sum, p) => sum + p.elo, 0) / team.length;

/**
 * İki takımlı maçın (1v1 dahil) ELO değişimleri.
 * @param {object} input
 * @param {[RatedPlayer[], RatedPlayer[]]} input.teams Takım 1 ve takım 2
 * @param {1 | 2} input.winnerTeam
 * @returns {EloResult[]} Takım 1 sonra takım 2, girdideki sırayla
 * @throws {Error} Takımlardan biri boşsa veya kazanan takım 1/2 değilse
 */
export function rateTeams({ teams, winnerTeam }) {
  if (teams.length !== 2 || teams.some((team) => team.length === 0)) {
    throw new Error('ELO hesabı için iki dolu takım gerekir');
  }
  if (winnerTeam !== 1 && winnerTeam !== 2) throw new Error('Kazanan takım 1 veya 2 olmalı');
  const averages = teams.map(average);

  return teams.flatMap((team, index) => {
    const teamNo = /** @type {1 | 2} */ (index + 1);
    const won = teamNo === winnerTeam;
    const opponentRating = averages[1 - index];
    return team.map((player) => {
      const eloAfter = newRating({
        rating: player.elo,
        opponentRating,
        score: won ? 1 : 0,
        k: kFactor(player.matchesPlayed),
      });
      return {
        playerId: player.playerId,
        team: teamNo,
        outcome: won ? 'win' : 'loss',
        eloBefore: player.elo,
        eloAfter,
        delta: eloAfter - player.elo,
      };
    });
  });
}

/**
 * 1v1 kısayolu.
 * @param {RatedPlayer} winner
 * @param {RatedPlayer} loser
 * @returns {{ winner: EloResult, loser: EloResult }}
 */
export function rate1v1(winner, loser) {
  const [w, l] = rateTeams({ teams: [[winner], [loser]], winnerTeam: 1 });
  return { winner: w, loser: l };
}

/**
 * Puan değişimini kullanıcıya göstermek için: "+16 → 1016", "−16 → 984", "±0 → 100".
 * @param {number} delta
 * @param {number} eloAfter
 * @returns {string}
 */
export function formatDelta(delta, eloAfter) {
  const sign = delta > 0 ? `+${delta}` : delta < 0 ? `−${Math.abs(delta)}` : '±0';
  return `${sign} → ${eloAfter}`;
}
