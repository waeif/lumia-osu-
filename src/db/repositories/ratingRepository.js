/**
 * player_ratings (sunucu bazlı güncel ELO) ve rating_history (her değişim) tabloları.
 *
 * ELO'nun nasıl hesaplanacağı (K = 32 vb.) Faz 7'de saf fonksiyon olarak yazılır; bu dosya
 * yalnızca hesaplanmış sonucu saklar ve okur. `applyChange` tek başına transaction açmaz:
 * maç sonucu ile birlikte `transactions.js` içinden çağrılır ki hepsi birlikte kaydedilsin.
 */
import { normalizePage } from '../pagination.js';

/** Hiç maç oynamamış oyuncunun ELO'su (SQL'deki varsayılanla aynı). */
export const STARTING_ELO = 1000;

/** @typedef {'mac' | 'duzeltme_geri_al' | 'duzeltme'} RatingReason */

/**
 * @typedef {object} PlayerRating
 * @property {number} elo
 * @property {number} matchesPlayed
 * @property {number} wins
 * @property {number} losses
 * @property {number | null} rank Sunucu sıralamasındaki yeri; hiç maç oynamadıysa null
 */

/**
 * @typedef {object} LeaderboardRow
 * @property {number} rank 1'den başlar
 * @property {number} playerId
 * @property {string} discordId
 * @property {string | null} osuUsername
 * @property {string | null} osuCountryCode
 * @property {number} elo
 * @property {number} matchesPlayed
 * @property {number} wins
 * @property {number} losses
 */

/**
 * @typedef {object} RatingChange
 * @property {number} playerId
 * @property {number} matchId
 * @property {number} eloBefore Hesaplamada kullanılan değer; güncel değerle aynı olmalı
 * @property {number} eloAfter
 * @property {RatingReason} reason
 * @property {'win' | 'loss'} outcome Oyuncunun bu maçtaki sonucu (geri almada: geri alınan sonuç)
 */

/**
 * @typedef {object} RatingHistoryRow
 * @property {number} id
 * @property {number} matchId
 * @property {number} tournamentId
 * @property {string} tournamentName
 * @property {number} eloBefore
 * @property {number} eloAfter
 * @property {number} delta
 * @property {RatingReason} reason
 * @property {string} createdAt
 */

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createRatingRepository(db) {
  const selectRating = db.prepare(`
    SELECT r.elo,
           r.matches_played AS matchesPlayed,
           r.wins,
           r.losses,
           -- Sıralamadaki yer: leaderboard ile aynı sıralama kuralına göre öndeki oyuncu sayısı + 1
           CASE WHEN r.matches_played > 0 THEN
             (SELECT COUNT(*) + 1 FROM player_ratings o
               WHERE o.guild_id = r.guild_id AND o.matches_played > 0
                 AND (o.elo > r.elo
                      OR (o.elo = r.elo AND o.wins > r.wins)
                      OR (o.elo = r.elo AND o.wins = r.wins AND o.player_id < r.player_id)))
           END AS rank
      FROM player_ratings r
     WHERE r.guild_id = ? AND r.player_id = ?`);
  // Sıralamada yalnızca en az bir maç oynamış oyuncular yer alır.
  // Eşitlikte: daha çok galibiyet, sonra daha eski kayıt (player_id) önce.
  const selectLeaderboard = db.prepare(`
    SELECT r.player_id       AS playerId,
           p.discord_id      AS discordId,
           p.osu_username    AS osuUsername,
           p.osu_country_code AS osuCountryCode,
           r.elo,
           r.matches_played  AS matchesPlayed,
           r.wins,
           r.losses
      FROM player_ratings r
      JOIN players p ON p.id = r.player_id
     WHERE r.guild_id = @guildId AND r.matches_played > 0
     ORDER BY r.elo DESC, r.wins DESC, r.player_id ASC
     LIMIT @limit OFFSET @offset`);
  const selectLeaderboardCount = db.prepare(
    'SELECT COUNT(*) AS n FROM player_ratings WHERE guild_id = ? AND matches_played > 0',
  );
  const selectHistory = db.prepare(`
    SELECT h.id,
           h.match_id      AS matchId,
           m.tournament_id AS tournamentId,
           t.name          AS tournamentName,
           h.elo_before    AS eloBefore,
           h.elo_after     AS eloAfter,
           h.delta,
           h.reason,
           h.created_at    AS createdAt
      FROM rating_history h
      JOIN matches m     ON m.id = h.match_id
      JOIN tournaments t ON t.id = m.tournament_id
     WHERE h.guild_id = @guildId AND h.player_id = @playerId
     ORDER BY h.created_at DESC, h.id DESC
     LIMIT @limit OFFSET @offset`);
  const selectHistoryCount = db.prepare(
    'SELECT COUNT(*) AS n FROM rating_history WHERE guild_id = ? AND player_id = ?',
  );
  const selectCurrentElo = db.prepare(
    'SELECT elo FROM player_ratings WHERE guild_id = ? AND player_id = ?',
  );
  // Sayaç değişimleri: mac/duzeltme → +1, duzeltme_geri_al → −1 (geri alınan sonuç düşülür).
  // Not: UPSERT kullanılmaz; SQLite CHECK kısıtını çakışma çözülmeden önce eklenecek satıra
  // uygular, bu yüzden −1'lik geri alma satırı reddedilirdi. Önce UPDATE, satır yoksa INSERT.
  const updateRating = db.prepare(`
    UPDATE player_ratings
       SET elo = @eloAfter,
           matches_played = matches_played + @step,
           wins = wins + @winStep,
           losses = losses + @lossStep,
           updated_at = @now
     WHERE guild_id = @guildId AND player_id = @playerId`);
  const insertRating = db.prepare(`
    INSERT INTO player_ratings (guild_id, player_id, elo, matches_played, wins, losses, updated_at)
    VALUES (@guildId, @playerId, @eloAfter, @step, @winStep, @lossStep, @now)`);
  const insertHistory = db.prepare(`
    INSERT INTO rating_history (guild_id, player_id, match_id, elo_before, elo_after, delta, reason, created_at)
    VALUES (@guildId, @playerId, @matchId, @eloBefore, @eloAfter, @eloAfter - @eloBefore, @reason, @now)`);

  return {
    /**
     * Oyuncunun bu sunucudaki ELO'su; kaydı yoksa başlangıç değerleri.
     * @param {string} guildId
     * @param {number} playerId
     * @returns {PlayerRating}
     */
    getOrDefault(guildId, playerId) {
      return (
        selectRating.get(guildId, playerId) ?? {
          elo: STARTING_ELO,
          matchesPlayed: 0,
          wins: 0,
          losses: 0,
          rank: null,
        }
      );
    },

    /**
     * `/siralama`: sunucu ELO sıralaması, sayfalı.
     * @param {string} guildId
     * @param {import('../pagination.js').PageOptions} [options]
     * @returns {import('../pagination.js').Page<LeaderboardRow>}
     */
    leaderboardPage(guildId, options) {
      const { page, pageSize, limit, offset } = normalizePage(options);
      const items = selectLeaderboard
        .all({ guildId, limit, offset })
        .map((row, index) => ({ rank: offset + index + 1, ...row }));
      return { items, total: selectLeaderboardCount.get(guildId).n, page, pageSize };
    },

    /**
     * Oyuncunun ELO değişim geçmişi, en yeni önce, sayfalı.
     * @param {string} guildId
     * @param {number} playerId
     * @param {import('../pagination.js').PageOptions} [options]
     * @returns {import('../pagination.js').Page<RatingHistoryRow>}
     */
    historyPage(guildId, playerId, options) {
      const { page, pageSize, limit, offset } = normalizePage(options);
      const items = selectHistory.all({ guildId, playerId, limit, offset });
      return { items, total: selectHistoryCount.get(guildId, playerId).n, page, pageSize };
    },

    /**
     * Bir ELO değişimini kaydeder: güncel değeri ve sayaçları günceller, geçmişe satır ekler.
     * Transaction içinde çağrılmalıdır (transactions.js).
     * @param {string} guildId
     * @param {RatingChange} change
     * @param {string} [now]
     * @throws {Error} `eloBefore` güncel ELO ile uyuşmuyorsa (eski veriyle hesaplanmış) — transaction geri alınır
     */
    applyChange(guildId, change, now = new Date().toISOString()) {
      const current = selectCurrentElo.get(guildId, change.playerId)?.elo ?? STARTING_ELO;
      if (current !== change.eloBefore) {
        throw new Error(
          `ELO uyuşmazlığı: oyuncu ${change.playerId} için beklenen ${change.eloBefore}, güncel ${current}`,
        );
      }
      const step = change.reason === 'duzeltme_geri_al' ? -1 : 1;
      const params = {
        guildId,
        playerId: change.playerId,
        eloAfter: change.eloAfter,
        step,
        winStep: change.outcome === 'win' ? step : 0,
        lossStep: change.outcome === 'loss' ? step : 0,
        now,
      };
      if (updateRating.run(params).changes === 0) {
        // İlk maç: satır yok. Geri alma için satırın olması gerekir; yoksa CHECK reddeder.
        insertRating.run(params);
      }
      insertHistory.run({
        guildId,
        playerId: change.playerId,
        matchId: change.matchId,
        eloBefore: change.eloBefore,
        eloAfter: change.eloAfter,
        reason: change.reason,
        now,
      });
    },
  };
}
