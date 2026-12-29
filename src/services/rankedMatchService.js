/**
 * Eşleştirme maçı sonucu (Faz 7): ELO hesaplanır (`elo.js`) ve maç sonucu ile birlikte tek
 * transaction'da kaydedilir. Discord'dan bağımsızdır; komutlar ve (Faz 9'da) osu! lobisi kullanır.
 */
import { CONFIRM_TIMEOUT_MS } from '../lib/constants.js';
import { UserError } from '../lib/errors.js';
import { SYSTEM_ACTOR } from '../db/rankedTransactions.js';
import { rateTeams } from './elo.js';

/** Bu süre içinde sonuçlanmayan maç otomatik iptal edilir (oyuncular kilitli kalmasın). */
export const MATCH_EXPIRY_MS = 24 * 60 * 60_000;

/** İptal isteğinin geçerlilik süresi: rakip takım bu sürede onaylamazsa istek düşer. */
export const CANCEL_REQUEST_TTL_MS = CONFIRM_TIMEOUT_MS;

/** İptal sebepleri (veritabanına ve kanala yazılan metin). */
export const CANCEL_REASONS = Object.freeze({
  agreed: 'İki takım da iptali onayladı.',
  expired: '24 saat içinde sonuçlanmadı.',
  restarted: 'Lumia yeniden başlatıldı; osu! lobisi kapandığı için maç yarıda kaldı.',
});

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

/**
 * İptal isteği butonunun kimliği: maç + isteğin zamanı (ms, 36 tabanında).
 * @param {number} matchId
 * @param {number} requestedAt ms
 */
export const cancelKey = (matchId, requestedAt) => `${matchId}-${requestedAt.toString(36)}`;

/** @returns {UserError} */
const staleCancel = () =>
  new UserError(
    'Bu iptal isteği artık geçerli değil (süresi doldu veya maç değişti).',
    'Maç hâlâ sürüyorsa iptal için `/mac iptal` komutunu tekrar kullan.',
  );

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
   * Bekleyen iptal istekleri (bellekte; bot yeniden başlarsa düşer, oyuncu tekrar ister).
   * @type {Map<string, { matchId: number, team: 1 | 2, discordId: string, at: number }>}
   *   anahtar: `${guildId}:${matchId}`
   */
  const cancelRequests = new Map();

  /** Süresi dolmuş istekleri siler. */
  function pruneCancelRequests() {
    for (const [k, request] of cancelRequests) {
      if (now() - request.at > CANCEL_REQUEST_TTL_MS) cancelRequests.delete(k);
    }
  }

  /**
   * Maçı iptal eder (ELO değişmez) ve güncel kaydı döndürür.
   * @param {string} guildId
   * @param {number} matchId
   * @param {string} reason
   * @param {string} actorId
   */
  function cancelMatch(guildId, matchId, reason, actorId) {
    const result = repos.transactions.cancelRankedMatch(guildId, {
      matchId,
      reason,
      actorId,
      now: new Date(now()).toISOString(),
    });
    cancelRequests.delete(`${guildId}:${matchId}`);
    if (!result.ok) throw matchNotActive();
    return repos.rankedMatches.findById(guildId, matchId);
  }

  /** `before` öncesinde açılmış bitmemiş maçların hepsini (tüm sunucular) iptal eder. */
  function cancelActiveBefore(before, reason) {
    const cancelled = [];
    for (const { guildId, id } of repos.rankedMatches.staleActive(before)) {
      const result = repos.transactions.cancelRankedMatch(guildId, {
        matchId: id,
        reason,
        actorId: SYSTEM_ACTOR,
        now: new Date(now()).toISOString(),
      });
      cancelRequests.delete(`${guildId}:${id}`);
      if (result.ok) cancelled.push(repos.rankedMatches.findById(guildId, id));
    }
    return cancelled;
  }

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
     * @param {'skor' | 'hukmen'} [input.resultType]
     * @returns {{ match: import('../db/repositories/rankedMatchRepository.js').RankedMatch, results: import('./elo.js').EloResult[] }}
     * @throws {UserError} Maç yoksa, bitmişse veya skor berabereyse
     */
    complete({ guildId, matchId, team1Score, team2Score, actorId, resultType = 'skor' }) {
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
        resultType,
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
     * `/mac iptal`: oyuncu kendi bitmemiş maçının iptalini ister. Rakip takımın geçerli bir isteği
     * zaten varsa iki takım anlaşmış sayılır ve maç hemen iptal edilir (ELO değişmez).
     * @param {{ guildId: string, discordId: string }} input
     * @returns {{ kind: 'requested', match: import('../db/repositories/rankedMatchRepository.js').RankedMatch, key: string, team: 1 | 2, expiresAt: number }
     *   | { kind: 'cancelled', match: import('../db/repositories/rankedMatchRepository.js').RankedMatch }}
     * @throws {UserError}
     */
    requestCancel({ guildId, discordId }) {
      const player = repos.players.findByDiscordId(discordId);
      const match = player && repos.rankedMatches.findActiveOfPlayer(guildId, player.id);
      if (!match) {
        throw new UserError(
          'Bu sunucuda iptal edilecek bir maçın yok.',
          'Durumunu `/kuyruk durum` ile görebilirsin.',
        );
      }
      const team = /** @type {1 | 2} */ (match.players.find((p) => p.playerId === player.id).team);
      pruneCancelRequests();
      const mapKey = `${guildId}:${match.id}`;
      const pending = cancelRequests.get(mapKey);
      if (pending && pending.team !== team) {
        return {
          kind: 'cancelled',
          match: cancelMatch(guildId, match.id, CANCEL_REASONS.agreed, discordId),
        };
      }
      if (pending) {
        throw new UserError(
          'Takımın bu maçın iptalini zaten istedi.',
          'Rakip takımın 🗑️ İptali onayla butonuna basmasını bekle.',
        );
      }
      const at = now();
      cancelRequests.set(mapKey, { matchId: match.id, team, discordId, at });
      repos.audit.log({
        guildId,
        actorId: discordId,
        action: 'eslesme_iptal_iste',
        targetType: 'ranked_match',
        targetId: match.id,
        details: { team },
      });
      return {
        kind: 'requested',
        match,
        key: cancelKey(match.id, at),
        team,
        expiresAt: at + CANCEL_REQUEST_TTL_MS,
      };
    },

    /**
     * 🗑️ İptali onayla (rakip takımdan biri): istek bellekten yeniden okunur, buton kimliğine
     * güvenilmez. Maç iptal edilir; ELO değişmez.
     * @param {{ guildId: string, key: string | null, discordId: string }} input
     */
    confirmCancel({ guildId, key, discordId }) {
      const parsed = parseReportKey(key);
      if (!parsed) throw staleCancel();
      pruneCancelRequests();
      const pending = cancelRequests.get(`${guildId}:${parsed.matchId}`);
      if (!pending || cancelKey(pending.matchId, pending.at) !== key) throw staleCancel();
      const match = repos.rankedMatches.findById(guildId, parsed.matchId);
      if (!match) throw staleCancel();
      if (match.status !== 'lobi_bekliyor' && match.status !== 'devam_ediyor')
        throw matchNotActive();
      const responder = match.players.find((p) => p.discordId === discordId);
      if (!responder) {
        throw new UserError(
          'Bu maçta oynamadığın için iptali onaylayamazsın.',
          'Yalnızca rakip takımdaki oyuncular iptali onaylayabilir.',
        );
      }
      if (responder.team === pending.team) {
        throw new UserError(
          'İptali senin takımın istedi; rakip takımın onayı bekleniyor.',
          'Rakibin 🗑️ İptali onayla butonuna basınca maç iptal edilir.',
        );
      }
      return { match: cancelMatch(guildId, match.id, CANCEL_REASONS.agreed, discordId) };
    },

    /**
     * osu! lobisi: rakip zamanında gelmedi → gelen takım **hükmen** kazanır (1–0, ELO uygulanır).
     * @param {{ guildId: string, matchId: number, winnerTeam: 1 | 2 }} input
     */
    forfeit({ guildId, matchId, winnerTeam }) {
      return this.complete({
        guildId,
        matchId,
        team1Score: winnerTeam === 1 ? 1 : 0,
        team2Score: winnerTeam === 2 ? 1 : 0,
        actorId: SYSTEM_ACTOR,
        resultType: 'hukmen',
      });
    },

    /**
     * osu! lobisi: iki taraf da gelmedi → maç iptal (ELO değişmez).
     * @param {{ guildId: string, matchId: number, reason: string }} input
     */
    cancelBySystem({ guildId, matchId, reason }) {
      return cancelMatch(guildId, matchId, reason, SYSTEM_ACTOR);
    },

    /**
     * Zaman aşımı: `MATCH_EXPIRY_MS` içinde sonuçlanmayan tüm maçları (tüm sunucular) iptal eder.
     * ELO değişmez. Periyodik olarak çağrılır (index.js).
     * @returns {import('../db/repositories/rankedMatchRepository.js').RankedMatch[]} İptal edilenler
     */
    expireStale() {
      return cancelActiveBefore(
        new Date(now() - MATCH_EXPIRY_MS).toISOString(),
        CANCEL_REASONS.expired,
      );
    },

    /**
     * Bot açılışı: lobileri bellekte tutulduğu için önceki çalışmadan kalan tüm bitmemiş maçlar
     * yarıda kalmıştır; hepsi iptal edilir (ELO değişmez). Kuyruk başlamadan çağrılır.
     * @returns {import('../db/repositories/rankedMatchRepository.js').RankedMatch[]} İptal edilenler
     */
    cancelInterrupted() {
      return cancelActiveBefore(new Date(now() + 1).toISOString(), CANCEL_REASONS.restarted);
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
