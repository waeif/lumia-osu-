/**
 * Eşleştirme maçı sonucu (Faz 7): ELO hesaplanır (`elo.js`) ve maç sonucu ile birlikte tek
 * transaction'da kaydedilir. Discord'dan bağımsızdır; komutlar ve (Faz 9'da) osu! lobisi kullanır.
 */
import { UserError } from '../lib/errors.js';
import { rateTeams } from './elo.js';

/**
 * Bitmiş/iptal edilmiş maç için kullanıcı hatası.
 * @returns {UserError}
 */
export const matchNotActive = () =>
  new UserError(
    'Bu maç zaten sonuçlandı veya iptal edildi.',
    'Güncel durumu `/kuyruk durum` ile görebilirsin.',
  );

/**
 * Maçtaki oyuncuların güncel puanlarıyla ELO değişimlerini hesaplar.
 * @param {import('../db/index.js').Repositories} repos
 * @param {string} guildId
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match
 * @param {1 | 2} winnerTeam
 * @returns {{ results: import('./elo.js').EloResult[], changes: import('../db/repositories/ratingRepository.js').RatingChange[] }}
 */
export function computeRatingChanges(repos, guildId, match, winnerTeam) {
  const rated = (team) =>
    match.players
      .filter((p) => p.team === team)
      .map((p) => ({
        playerId: p.playerId,
        ...repos.ratings.current(guildId, p.playerId, match.mode),
      }));
  const results = rateTeams({ teams: [rated(1), rated(2)], winnerTeam });
  const changes = results.map((r) => ({
    playerId: r.playerId,
    mode: match.mode,
    rankedMatchId: match.id,
    eloBefore: r.eloBefore,
    eloAfter: r.eloAfter,
    reason: /** @type {const} */ ('mac'),
    outcome: r.outcome,
  }));
  return { results, changes };
}

/**
 * @param {object} deps
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {() => number} [deps.now]
 */
export function createRankedMatchService({ repos, now = Date.now }) {
  return {
    /**
     * Sonucu kesinleştirir ve ELO'yu günceller. Yetki (kimin onaylayabileceği) çağıran tarafta
     * kontrol edilir; burada yalnızca maçın durumu ve skor denetlenir.
     * @param {object} input
     * @param {string} input.guildId
     * @param {number} input.matchId
     * @param {number} input.team1Score
     * @param {number} input.team2Score
     * @param {string} input.actorId
     * @returns {{ match: import('../db/repositories/rankedMatchRepository.js').RankedMatch, results: import('./elo.js').EloResult[] }}
     * @throws {UserError} Maç yoksa, bitmişse veya skor berabereyse
     */
    complete({ guildId, matchId, team1Score, team2Score, actorId }) {
      const match = repos.rankedMatches.findById(guildId, matchId);
      if (!match) {
        throw new UserError(
          'Bu maç bulunamadı.',
          'Güncel maçını `/kuyruk durum` ile görebilirsin.',
        );
      }
      if (match.status !== 'lobi_bekliyor' && match.status !== 'devam_ediyor')
        throw matchNotActive();
      if (team1Score === team2Score) {
        throw new UserError(
          'Maç berabere bitemez.',
          'Skoru kazananı belli edecek şekilde yaz (ör. `3-1`).',
        );
      }
      const winnerTeam = team1Score > team2Score ? 1 : 2;
      const { results, changes } = computeRatingChanges(repos, guildId, match, winnerTeam);
      const outcome = repos.transactions.completeRankedMatch(guildId, {
        matchId,
        winnerTeam,
        team1Score,
        team2Score,
        actorId,
        ratingChanges: changes,
        now: new Date(now()).toISOString(),
      });
      if (!outcome.ok) throw matchNotActive();
      return { match: repos.rankedMatches.findById(guildId, matchId), results };
    },
  };
}
