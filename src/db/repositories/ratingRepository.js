/**
 * player_ratings (sunucu ve mod bazlı güncel ELO) ve rating_history (her değişim) tabloları.
 *
 * Her mod (`1v1`, `2v2`) için ayrı ELO tutulur (Faz 7). ELO'nun nasıl hesaplanacağı
 * `services/elo.js` içindeki saf fonksiyonlardadır; bu dosya yalnızca hesaplanmış sonucu saklar
 * ve okur. `applyChange` tek başına transaction açmaz: maç sonucu ile birlikte
 * `transactions.js` içinden çağrılır ki hepsi birlikte kaydedilsin.
 */
import { normalizePage } from '../pagination.js';

/** Hiç maç oynamamış oyuncunun ELO'su (SQL'deki varsayılanla aynı). */
export const STARTING_ELO = 1000;

/** ELO'nun inebileceği en düşük değer (SQL CHECK ile aynı). */
export const ELO_FLOOR = 100;

/** Eşleştirme modları. */
export const MODES = Object.freeze(/** @type {const} */ (['1v1', '2v2']));

/** @typedef {'1v1' | '2v2'} Mode */

/** @typedef {'mac' | 'duzeltme_geri_al' | 'duzeltme'} RatingReason */

/**
 * @typedef {object} PlayerRating
 * @property {number} elo
 * @property {number} matchesPlayed
 * @property {number} wins
 * @property {number} losses
 * @property {number | null} rank Sunucunun bu moddaki sıralamasındaki yeri; hiç maç oynamadıysa null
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
 * Bir ELO değişimi. Yeni değişimler eşleştirme maçına (`rankedMatchId`) bağlıdır; `matchId`
 * yalnızca 002 öncesi turnuva kayıtları içindir.
 * @typedef {object} RatingChange
 * @property {number} playerId
 * @property {Mode} mode
 * @property {number} [rankedMatchId]
 * @property {number} [matchId]
 * @property {number} eloBefore Hesaplamada kullanılan değer; güncel değerle aynı olmalı
 * @property {number} eloAfter
 * @property {RatingReason} reason
 * @property {'win' | 'loss'} outcome Oyuncunun bu maçtaki sonucu (geri almada: geri alınan sonuç)
 */

/**
 * @typedef {object} RatingHistoryRow
 * @property {number} id
 * @property {Mode} mode
 * @property {number | null} rankedMatchId
 * @property {number | null} matchId Eski turnuva kaydı
 * @property {number} eloBefore
 * @property {number} eloAfter
 * @property {number} delta
 * @property {RatingReason} reason
 * @property {string} createdAt
 */

/**
 * @param {string} mode
 * @returns {mode is Mode}
 */
export function isMode(mode) {
  return MODES.includes(/** @type {Mode} */ (mode));
}

/** @param {string} mode */
function assertMode(mode) {
  if (!isMode(mode)) throw new Error(`Geçersiz mod: "${mode}"`);
}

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
               WHERE o.guild_id = r.guild_id AND o.mode = r.mode AND o.matches_played > 0
                 AND (o.elo > r.elo
                      OR (o.elo = r.elo AND o.wins > r.wins)
                      OR (o.elo = r.elo AND o.wins = r.wins AND o.player_id < r.player_id)))
           END AS rank
      FROM player_ratings r
     WHERE r.guild_id = ? AND r.mode = ? AND r.player_id = ?`);
  // Sıralamada yalnızca en az bir maç oynamış oyuncular yer alır.
  // Eşitlikte: daha çok galibiyet, sonra daha eski kayıt (player_id) önce.
  const selectLeaderboard = db.prepare(`
    SELECT r.player_id        AS playerId,
           p.discord_id       AS discordId,
           p.osu_username     AS osuUsername,
           p.osu_country_code AS osuCountryCode,
           r.elo,
           r.matches_played   AS matchesPlayed,
           r.wins,
           r.losses
      FROM player_ratings r
      JOIN players p ON p.id = r.player_id
     WHERE r.guild_id = @guildId AND r.mode = @mode AND r.matches_played > 0
     ORDER BY r.elo DESC, r.wins DESC, r.player_id ASC
     LIMIT @limit OFFSET @offset`);
  const selectLeaderboardCount = db.prepare(
    'SELECT COUNT(*) AS n FROM player_ratings WHERE guild_id = ? AND mode = ? AND matches_played > 0',
  );
  const selectHistory = db.prepare(`
    SELECT h.id,
           h.mode,
           h.ranked_match_id AS rankedMatchId,
           h.match_id        AS matchId,
           h.elo_before      AS eloBefore,
           h.elo_after       AS eloAfter,
           h.delta,
           h.reason,
           h.created_at      AS createdAt
      FROM rating_history h
     WHERE h.guild_id = @guildId AND h.player_id = @playerId AND h.mode = @mode
     ORDER BY h.created_at DESC, h.id DESC
     LIMIT @limit OFFSET @offset`);
  const selectHistoryCount = db.prepare(
    'SELECT COUNT(*) AS n FROM rating_history WHERE guild_id = ? AND player_id = ? AND mode = ?',
  );
  const selectCurrent = db.prepare(`
    SELECT elo, matches_played AS matchesPlayed FROM player_ratings
     WHERE guild_id = ? AND mode = ? AND player_id = ?`);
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
     WHERE guild_id = @guildId AND mode = @mode AND player_id = @playerId`);
  const insertRating = db.prepare(`
    INSERT INTO player_ratings (guild_id, mode, player_id, elo, matches_played, wins, losses, updated_at)
    VALUES (@guildId, @mode, @playerId, @eloAfter, @step, @winStep, @lossStep, @now)`);
  const insertHistory = db.prepare(`
    INSERT INTO rating_history (guild_id, mode, player_id, match_id, ranked_match_id,
                                elo_before, elo_after, delta, reason, created_at)
    VALUES (@guildId, @mode, @playerId, @matchId, @rankedMatchId,
            @eloBefore, @eloAfter, @eloAfter - @eloBefore, @reason, @now)`);

  const defaultRating = () => ({
    elo: STARTING_ELO,
    matchesPlayed: 0,
    wins: 0,
    losses: 0,
    rank: null,
  });

  return {
    /**
     * Oyuncunun bu sunucudaki bir moddaki ELO'su; kaydı yoksa başlangıç değerleri.
     * @param {string} guildId
     * @param {number} playerId
     * @param {Mode} [mode]
     * @returns {PlayerRating}
     */
    getOrDefault(guildId, playerId, mode = '1v1') {
      assertMode(mode);
      return selectRating.get(guildId, mode, playerId) ?? defaultRating();
    },

    /**
     * Hesaplama için güncel ELO ve oynanan maç sayısı (K katsayısı buna göre seçilir).
     * @param {string} guildId
     * @param {number} playerId
     * @param {Mode} mode
     * @returns {{ elo: number, matchesPlayed: number }}
     */
    current(guildId, playerId, mode) {
      assertMode(mode);
      return selectCurrent.get(guildId, mode, playerId) ?? { elo: STARTING_ELO, matchesPlayed: 0 };
    },

    /**
     * `/siralama`: sunucunun bir moddaki ELO sıralaması, sayfalı.
     * @param {string} guildId
     * @param {Mode} mode
     * @param {import('../pagination.js').PageOptions} [options]
     * @returns {import('../pagination.js').Page<LeaderboardRow>}
     */
    leaderboardPage(guildId, mode, options) {
      assertMode(mode);
      const { page, pageSize, limit, offset } = normalizePage(options);
      const items = selectLeaderboard
        .all({ guildId, mode, limit, offset })
        .map((row, index) => ({ rank: offset + index + 1, ...row }));
      return { items, total: selectLeaderboardCount.get(guildId, mode).n, page, pageSize };
    },

    /**
     * Oyuncunun bir moddaki ELO değişim geçmişi, en yeni önce, sayfalı.
     * @param {string} guildId
     * @param {number} playerId
     * @param {Mode} mode
     * @param {import('../pagination.js').PageOptions} [options]
     * @returns {import('../pagination.js').Page<RatingHistoryRow>}
     */
    historyPage(guildId, playerId, mode, options) {
      assertMode(mode);
      const { page, pageSize, limit, offset } = normalizePage(options);
      const items = selectHistory.all({ guildId, playerId, mode, limit, offset });
      return { items, total: selectHistoryCount.get(guildId, playerId, mode).n, page, pageSize };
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
      assertMode(change.mode);
      const rankedMatchId = change.rankedMatchId ?? null;
      const matchId = change.matchId ?? null;
      if ((rankedMatchId === null) === (matchId === null)) {
        throw new Error('ELO değişimi tam olarak bir maça bağlı olmalı');
      }
      const current = selectCurrent.get(guildId, change.mode, change.playerId)?.elo ?? STARTING_ELO;
      if (current !== change.eloBefore) {
        throw new Error(
          `ELO uyuşmazlığı: oyuncu ${change.playerId} için beklenen ${change.eloBefore}, güncel ${current}`,
        );
      }
      const step = change.reason === 'duzeltme_geri_al' ? -1 : 1;
      const params = {
        guildId,
        mode: change.mode,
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
        mode: change.mode,
        playerId: change.playerId,
        matchId,
        rankedMatchId,
        eloBefore: change.eloBefore,
        eloAfter: change.eloAfter,
        reason: change.reason,
        now,
      });
    },
  };
}
