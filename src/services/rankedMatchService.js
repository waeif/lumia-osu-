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

/** Bildirilebilecek en yüksek skor (yazım hatasını yakalamak için). */
export const MAX_SCORE = 20;

/**
 * `/mac sonuc` skor metnini çözer: "3-1", "3:1", "3 - 1" → { own: 3, opponent: 1 }.
 * @param {string} text
 * @returns {{ own: number, opponent: number }}
 * @throws {UserError} Biçim hatalı, beraberlik veya sınır dışı
 */
export function parseScore(text) {
  const match = /^\s*(\d{1,2})\s*[-:–]\s*(\d{1,2})\s*$/.exec(text ?? '');
  if (!match) {
    throw new UserError(
      '`skor` biçimi hatalı.',
      'Önce kendi takımının, sonra rakibin skorunu yaz: örneğin `3-1` (kazandın) veya `1-3` (kaybettin).',
    );
  }
  const own = Number(match[1]);
  const opponent = Number(match[2]);
  if (own > MAX_SCORE || opponent > MAX_SCORE) {
    throw new UserError(
      `\`skor\` en fazla ${MAX_SCORE} olabilir.`,
      'Skoru kontrol edip tekrar yaz.',
    );
  }
  if (own === opponent) {
    throw new UserError(
      'Maç berabere bitemez.',
      'Skoru kazananı belli edecek şekilde yaz (ör. `3-1`).',
    );
  }
  return { own, opponent };
}

/**
 * Bildirim butonlarının kimliği: maç + bildirimin zamanı. Eski bir mesajdaki buton, sonradan
 * yapılan başka bir bildirimi onaylayamasın diye zaman da taşınır (yine de veritabanından okunur).
 * @param {number} matchId
 * @param {string} reportedAt ISO 8601
 * @returns {string} ör. `12-lq2x9c0w`
 */
export const reportKey = (matchId, reportedAt) =>
  `${matchId}-${Date.parse(reportedAt).toString(36)}`;

/**
 * @param {string | null} raw
 * @returns {{ matchId: number, stamp: string } | null}
 */
export function parseReportKey(raw) {
  const match = /^(\d{1,12})-([0-9a-z]{1,12})$/.exec(raw ?? '');
  return match ? { matchId: Number(match[1]), stamp: match[2] } : null;
}

/** @returns {UserError} */
const staleReport = () =>
  new UserError(
    'Bu bildirim artık geçerli değil.',
    'Maçın güncel durumunu `/kuyruk durum` ile gör; gerekirse sonucu `/mac sonuc` ile yeniden bildir.',
  );

/**
 * @param {object} deps
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {() => number} [deps.now]
 */
export function createRankedMatchService({ repos, now = Date.now }) {
  /**
   * Butondaki bildirimi okur ve basan kişinin rakip takımda olduğunu doğrular.
   * @param {string} guildId
   * @param {string | null} rawKey customId'deki değer (güvenilmez)
   * @param {string} discordId Butona basan
   */
  function loadReportForResponder(guildId, rawKey, discordId) {
    const key = parseReportKey(rawKey);
    if (!key) throw staleReport();
    const match = repos.rankedMatches.findById(guildId, key.matchId);
    if (!match) throw staleReport();
    if (match.status !== 'lobi_bekliyor' && match.status !== 'devam_ediyor') throw matchNotActive();
    if (!match.reportedAt || reportKey(match.id, match.reportedAt) !== rawKey) throw staleReport();
    const responder = match.players.find((p) => p.discordId === discordId);
    if (!responder) {
      throw new UserError(
        'Bu maçta oynamadığın için sonucu onaylayamazsın.',
        'Yalnızca rakip takımdaki oyuncular onaylayabilir veya itiraz edebilir.',
      );
    }
    if (responder.team === match.reportedTeam) {
      throw new UserError(
        'Sonucu senin takımın bildirdi; rakip takımın onayı bekleniyor.',
        'Rakibin ✅ Onayla’ya basınca ELO güncellenir.',
      );
    }
    return match;
  }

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

    /**
     * `/mac sonuc`: oyuncu kendi bitmemiş maçının sonucunu bildirir (kendi takımı – rakip).
     * Rakip takım aynı sonucu zaten bildirmişse iki taraf anlaşmış sayılır ve sonuç kesinleşir.
     * @param {{ guildId: string, discordId: string, own: number, opponent: number }} input
     * @returns {{ kind: 'reported', match: import('../db/repositories/rankedMatchRepository.js').RankedMatch, key: string }
     *   | { kind: 'completed', match: import('../db/repositories/rankedMatchRepository.js').RankedMatch, results: import('./elo.js').EloResult[] }}
     * @throws {UserError}
     */
    report({ guildId, discordId, own, opponent }) {
      const player = repos.players.findByDiscordId(discordId);
      const match = player && repos.rankedMatches.findActiveOfPlayer(guildId, player.id);
      if (!match) {
        throw new UserError(
          'Bu sunucuda sonucu bildirilecek bir maçın yok.',
          'Maç bulmak için `/eslestir` yaz; durumunu `/kuyruk durum` ile görebilirsin.',
        );
      }
      const team = /** @type {1 | 2} */ (match.players.find((p) => p.playerId === player.id).team);
      const [team1Score, team2Score] = team === 1 ? [own, opponent] : [opponent, own];

      if (match.reportedBy !== null) {
        if (match.reportedTeam === team) {
          throw new UserError(
            'Bu maçın sonucu takımından zaten bildirildi.',
            'Rakip takımın ✅ Onayla’ya basmasını bekle; yanlışsa rakibin ⚠️ İtiraz et ile sıfırlayabilir.',
          );
        }
        if (match.reportedTeam1Score === team1Score && match.reportedTeam2Score === team2Score) {
          // İki takım aynı sonucu bildirdi: onay sayılır.
          return {
            kind: 'completed',
            ...this.complete({
              guildId,
              matchId: match.id,
              team1Score,
              team2Score,
              actorId: discordId,
            }),
          };
        }
        throw new UserError(
          'Rakibin bu maç için farklı bir sonuç bildirdi.',
          'Bildirimin altındaki ⚠️ İtiraz et butonuyla sıfırla, sonra doğru sonucu `/mac sonuc` ile bildir.',
        );
      }

      const result = repos.transactions.reportRankedResult(guildId, {
        matchId: match.id,
        reportedBy: discordId,
        reportedTeam: team,
        team1Score,
        team2Score,
        now: new Date(now()).toISOString(),
      });
      if (!result.ok) throw matchNotActive();
      return {
        kind: 'reported',
        match: repos.rankedMatches.findById(guildId, match.id),
        key: reportKey(match.id, result.reportedAt),
      };
    },

    /**
     * ✅ Onayla (rakip takımdan biri): bildirilen sonuç kesinleşir, ELO güncellenir.
     * @param {{ guildId: string, key: string | null, discordId: string }} input
     */
    confirm({ guildId, key, discordId }) {
      const match = loadReportForResponder(guildId, key, discordId);
      return this.complete({
        guildId,
        matchId: match.id,
        team1Score: match.reportedTeam1Score,
        team2Score: match.reportedTeam2Score,
        actorId: discordId,
      });
    },

    /**
     * ⚠️ İtiraz et (rakip takımdan biri): bildirim silinir, maç sürer; oyuncular yeniden bildirir.
     * @param {{ guildId: string, key: string | null, discordId: string }} input
     */
    dispute({ guildId, key, discordId }) {
      const match = loadReportForResponder(guildId, key, discordId);
      const result = repos.transactions.disputeRankedResult(guildId, {
        matchId: match.id,
        reportedAt: match.reportedAt,
        actorId: discordId,
      });
      if (!result.ok) throw staleReport();
      return { match: repos.rankedMatches.findById(guildId, match.id) };
    },
  };
}
