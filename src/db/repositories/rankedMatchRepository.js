/**
 * ranked_matches ve ranked_match_players tabloları — eşleştirme kuyruğundan çıkan maçlar (Faz 7).
 *
 * Durumlar: `lobi_bekliyor` → `devam_ediyor` → `tamamlandi` / `iptal`. Çok tablolu yazmalar
 * (maç + oyuncular, sonuç + ELO) `rankedTransactions.js` içindedir; bu dosya okur ve tek satırlık
 * güncellemeleri yapar. Her sorgu `guild_id` ile sınırlıdır.
 */
import { normalizePage } from '../pagination.js';

/** @typedef {'lobi_bekliyor' | 'devam_ediyor' | 'tamamlandi' | 'iptal'} RankedMatchStatus */

/** Bitmemiş maç durumları: bu durumdaki maçta olan oyuncu kuyruğa giremez. */
export const ACTIVE_RANKED_STATUSES = Object.freeze(
  /** @type {const} */ (['lobi_bekliyor', 'devam_ediyor']),
);

/**
 * @typedef {object} RankedMatchPlayer
 * @property {number} playerId
 * @property {string} discordId
 * @property {string | null} osuUsername
 * @property {1 | 2} team
 * @property {number} eloBefore Eşleşme anındaki ELO
 * @property {number | null} eloAfter Maç sonucu işlendiyse sonraki ELO (yoksa null)
 */

/**
 * @typedef {object} RankedMatch
 * @property {number} id
 * @property {string} guildId
 * @property {import('./ratingRepository.js').Mode} mode
 * @property {RankedMatchStatus} status
 * @property {1 | 2 | null} winnerTeam
 * @property {number | null} team1Score
 * @property {number | null} team2Score
 * @property {string | null} confirmedBy
 * @property {string | null} reportedBy
 * @property {1 | 2 | null} reportedTeam Bildireni içeren takım
 * @property {number | null} reportedTeam1Score
 * @property {number | null} reportedTeam2Score
 * @property {string | null} reportedAt
 * @property {string | null} cancelReason
 * @property {string | null} announcementChannelId
 * @property {string | null} announcementMessageId
 * @property {string} createdAt
 * @property {string | null} finishedAt
 * @property {number | null} lobbyId osu! multiplayer lobi ID'si (Faz 8)
 * @property {number | null} mapPoolId Seçilen havuz (silinmişse null)
 * @property {string | null} mapPoolName
 * @property {number | null} mapPoolElo
 * @property {number | null} team1Roll
 * @property {number | null} team2Roll
 * @property {1 | 2 | null} firstPickTeam Roll'u kazanan (ilk seçimi yapan) takım
 * @property {'skor' | 'hukmen' | null} resultType Tamamlanmış maçta: oynandı / hükmen
 * @property {RankedMatchPlayer[]} players Takım, sonra ELO (yüksekten) sırasıyla
 */

const MATCH_COLUMNS = `
  m.id,
  m.guild_id                AS guildId,
  m.mode,
  m.status,
  m.winner_team             AS winnerTeam,
  m.team1_score             AS team1Score,
  m.team2_score             AS team2Score,
  m.confirmed_by            AS confirmedBy,
  m.reported_by             AS reportedBy,
  m.reported_team           AS reportedTeam,
  m.reported_team1_score    AS reportedTeam1Score,
  m.reported_team2_score    AS reportedTeam2Score,
  m.reported_at             AS reportedAt,
  m.cancel_reason           AS cancelReason,
  m.announcement_channel_id AS announcementChannelId,
  m.announcement_message_id AS announcementMessageId,
  m.created_at              AS createdAt,
  m.finished_at             AS finishedAt,
  m.lobby_id                AS lobbyId,
  m.map_pool_id             AS mapPoolId,
  mp.name                   AS mapPoolName,
  mp.elo                    AS mapPoolElo,
  m.team1_roll              AS team1Roll,
  m.team2_roll              AS team2Roll,
  m.first_pick_team         AS firstPickTeam,
  m.result_type             AS resultType`;

/**
 * @typedef {object} RankedHistoryRow
 * @property {number} rankedMatchId
 * @property {import('./ratingRepository.js').Mode} mode
 * @property {boolean} won
 * @property {number} ownScore
 * @property {number} opponentScore
 * @property {string} opponents Rakip osu! adları, virgülle
 * @property {number | null} eloBefore
 * @property {number | null} eloAfter
 * @property {string} finishedAt
 */

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createRankedMatchRepository(db) {
  const selectMatch = db.prepare(
    `SELECT ${MATCH_COLUMNS}
       FROM ranked_matches m LEFT JOIN map_pools mp ON mp.id = m.map_pool_id
      WHERE m.guild_id = ? AND m.id = ?`,
  );
  const selectPlayers = db.prepare(`
    SELECT rp.player_id    AS playerId,
           p.discord_id    AS discordId,
           p.osu_username  AS osuUsername,
           rp.team,
           rp.elo_before   AS eloBefore,
           (SELECT h.elo_after FROM rating_history h
             WHERE h.ranked_match_id = rp.ranked_match_id AND h.player_id = rp.player_id
               AND h.reason = 'mac'
             ORDER BY h.id DESC LIMIT 1) AS eloAfter
      FROM ranked_match_players rp
      JOIN players p ON p.id = rp.player_id
     WHERE rp.ranked_match_id = ?
     ORDER BY rp.team, rp.elo_before DESC, rp.player_id`);
  const selectActiveOfPlayer = db.prepare(`
    SELECT m.id
      FROM ranked_match_players rp
      JOIN ranked_matches m ON m.id = rp.ranked_match_id
     WHERE m.guild_id = @guildId AND rp.player_id = @playerId
       AND m.status IN ('lobi_bekliyor', 'devam_ediyor')
     ORDER BY m.id DESC
     LIMIT 1`);
  const selectActivePlayerIds = db.prepare(`
    SELECT DISTINCT rp.player_id AS playerId
      FROM ranked_match_players rp
      JOIN ranked_matches m ON m.id = rp.ranked_match_id
     WHERE m.guild_id = ? AND m.status IN ('lobi_bekliyor', 'devam_ediyor')`);
  // Son maçtaki rakipler (tekrar eşleşme engeli): oyuncunun bu moddaki en son maçının karşı takımı.
  const selectLastOpponents = db.prepare(`
    SELECT o.player_id AS playerId
      FROM ranked_match_players o
      JOIN ranked_match_players me ON me.ranked_match_id = o.ranked_match_id
                                  AND me.player_id = @playerId AND o.team <> me.team
     WHERE o.ranked_match_id = (
       SELECT m.id FROM ranked_matches m
         JOIN ranked_match_players x ON x.ranked_match_id = m.id AND x.player_id = @playerId
        WHERE m.guild_id = @guildId AND m.mode = @mode AND m.status <> 'iptal'
        ORDER BY m.id DESC LIMIT 1)`);
  const updateAnnouncement = db.prepare(`
    UPDATE ranked_matches SET announcement_channel_id = @channelId, announcement_message_id = @messageId
     WHERE guild_id = @guildId AND id = @id`);
  // Bildirim yalnızca bitmemiş ve bekleyen bildirimi olmayan maça yazılır (iki kişi aynı anda
  // bildirirse yalnızca biri kazanır).
  const updateReport = db.prepare(`
    UPDATE ranked_matches
       SET reported_by = @reportedBy, reported_team = @reportedTeam,
           reported_team1_score = @team1Score, reported_team2_score = @team2Score, reported_at = @now
     WHERE guild_id = @guildId AND id = @id AND reported_by IS NULL
       AND status IN ('lobi_bekliyor', 'devam_ediyor')`);
  const clearReportStmt = db.prepare(`
    UPDATE ranked_matches
       SET reported_by = NULL, reported_team = NULL, reported_team1_score = NULL,
           reported_team2_score = NULL, reported_at = NULL
     WHERE guild_id = @guildId AND id = @id AND reported_at = @reportedAt
       AND status IN ('lobi_bekliyor', 'devam_ediyor')`);
  // Lobi bilgileri (Faz 8): yalnızca bitmemiş maça yazılır.
  const updateLobby = db.prepare(`
    UPDATE ranked_matches SET lobby_id = @lobbyId, status = 'devam_ediyor', started_at = COALESCE(started_at, @now)
     WHERE guild_id = @guildId AND id = @id AND status IN ('lobi_bekliyor', 'devam_ediyor')`);
  const updatePool = db.prepare(`
    UPDATE ranked_matches SET map_pool_id = @poolId
     WHERE guild_id = @guildId AND id = @id AND status IN ('lobi_bekliyor', 'devam_ediyor')
       AND (@poolId IS NULL OR EXISTS (SELECT 1 FROM map_pools WHERE id = @poolId AND guild_id = @guildId))`);
  const updateRolls = db.prepare(`
    UPDATE ranked_matches
       SET team1_roll = @team1Roll, team2_roll = @team2Roll, first_pick_team = @firstPickTeam
     WHERE guild_id = @guildId AND id = @id AND status IN ('lobi_bekliyor', 'devam_ediyor')`);
  // Zaman aşımı taraması (tüm sunucular): bu andan önce kurulmuş, hâlâ bitmemiş maçlar.
  const selectStaleActive = db.prepare(`
    SELECT guild_id AS guildId, id
      FROM ranked_matches
     WHERE status IN ('lobi_bekliyor', 'devam_ediyor') AND created_at < ?
     ORDER BY id`);
  // Açılışta kapatılacak eski osu! lobileri (tüm sunucular), en yeni önce.
  const selectRecentLobbies = db.prepare(`
    SELECT lobby_id AS lobbyId
      FROM ranked_matches
     WHERE lobby_id IS NOT NULL AND created_at >= ?
     ORDER BY id DESC
     LIMIT ?`);
  const selectHistory = db.prepare(`
    SELECT m.id AS rankedMatchId,
           m.mode,
           m.winner_team = me.team AS won,
           CASE me.team WHEN 1 THEN m.team1_score ELSE m.team2_score END AS ownScore,
           CASE me.team WHEN 1 THEN m.team2_score ELSE m.team1_score END AS opponentScore,
           (SELECT group_concat(COALESCE(p.osu_username, '?'), ', ')
              FROM ranked_match_players o JOIN players p ON p.id = o.player_id
             WHERE o.ranked_match_id = m.id AND o.team <> me.team) AS opponents,
           h.elo_before AS eloBefore,
           h.elo_after  AS eloAfter,
           m.finished_at AS finishedAt
      FROM ranked_match_players me
      JOIN ranked_matches m ON m.id = me.ranked_match_id
      LEFT JOIN rating_history h
        ON h.ranked_match_id = m.id AND h.player_id = me.player_id AND h.reason = 'mac'
     WHERE m.guild_id = @guildId AND me.player_id = @playerId AND m.status = 'tamamlandi'
       AND (@mode IS NULL OR m.mode = @mode)
     ORDER BY m.finished_at DESC, m.id DESC
     LIMIT @limit OFFSET @offset`);
  const selectHistoryCount = db.prepare(`
    SELECT COUNT(*) AS n
      FROM ranked_match_players me
      JOIN ranked_matches m ON m.id = me.ranked_match_id
     WHERE m.guild_id = @guildId AND me.player_id = @playerId AND m.status = 'tamamlandi'
       AND (@mode IS NULL OR m.mode = @mode)`);

  return {
    /**
     * Maçı oyuncularıyla birlikte okur.
     * @param {string} guildId
     * @param {number} id
     * @returns {RankedMatch | undefined}
     */
    findById(guildId, id) {
      const match = selectMatch.get(guildId, id);
      return match && { ...match, players: selectPlayers.all(id) };
    },

    /**
     * Oyuncunun bu sunucudaki bitmemiş maçı (varsa).
     * @param {string} guildId
     * @param {number} playerId
     * @returns {RankedMatch | undefined}
     */
    findActiveOfPlayer(guildId, playerId) {
      const row = selectActiveOfPlayer.get({ guildId, playerId });
      return row && this.findById(guildId, row.id);
    },

    /**
     * Bu sunucuda bitmemiş maçı olan oyuncular (kuyruk taramasında tek sorgu).
     * @param {string} guildId
     * @returns {Set<number>}
     */
    activePlayerIds(guildId) {
      return new Set(selectActivePlayerIds.all(guildId).map((r) => r.playerId));
    },

    /**
     * Oyuncunun bu moddaki son (iptal edilmemiş) maçındaki rakipleri.
     * @param {string} guildId
     * @param {number} playerId
     * @param {import('./ratingRepository.js').Mode} mode
     * @returns {number[]}
     */
    lastOpponentIds(guildId, playerId, mode) {
      return selectLastOpponents.all({ guildId, playerId, mode }).map((r) => r.playerId);
    },

    /**
     * Eşleşme duyurusunun yeri (sonradan güncellemek için).
     * @param {string} guildId
     * @param {number} id
     * @param {string} channelId
     * @param {string} messageId
     */
    setAnnouncement(guildId, id, channelId, messageId) {
      updateAnnouncement.run({ guildId, id, channelId, messageId });
    },

    /**
     * Geçici sonuç yolu (`/mac sonuc`): bekleyen bildirimi yazar.
     * @param {string} guildId
     * @param {number} id
     * @param {{ reportedBy: string, reportedTeam: 1 | 2, team1Score: number, team2Score: number, now: string }} report
     * @returns {boolean} false: maç bitmiş veya zaten bekleyen bir bildirim var
     */
    setReport(guildId, id, report) {
      return updateReport.run({ guildId, id, ...report }).changes === 1;
    },

    /**
     * Bekleyen bildirimi siler (itiraz). `reportedAt` eşleşmezse (bildirim değişmiş) dokunmaz.
     * @param {string} guildId
     * @param {number} id
     * @param {string} reportedAt
     * @returns {boolean}
     */
    clearReport(guildId, id, reportedAt) {
      return clearReportStmt.run({ guildId, id, reportedAt }).changes === 1;
    },

    /**
     * osu! lobisi açıldı: lobi ID'si yazılır, maç `devam_ediyor` olur.
     * @param {string} guildId
     * @param {number} id
     * @param {number} lobbyId
     * @param {string} [now]
     * @returns {boolean} false: maç bitmiş/iptal
     */
    setLobby(guildId, id, lobbyId, now = new Date().toISOString()) {
      return updateLobby.run({ guildId, id, lobbyId, now }).changes === 1;
    },

    /**
     * Oylamayla seçilen havuz (yalnızca aynı sunucunun havuzu).
     * @param {string} guildId
     * @param {number} id
     * @param {number | null} poolId
     * @returns {boolean}
     */
    setPool(guildId, id, poolId) {
      return updatePool.run({ guildId, id, poolId }).changes === 1;
    },

    /**
     * Roll sonuçları ve ilk seçimi yapacak takım.
     * @param {string} guildId
     * @param {number} id
     * @param {{ team1Roll: number, team2Roll: number, firstPickTeam: 1 | 2 }} rolls
     * @returns {boolean}
     */
    setRolls(guildId, id, rolls) {
      return updateRolls.run({ guildId, id, ...rolls }).changes === 1;
    },

    /**
     * Verilen andan önce kurulmuş ve hâlâ bitmemiş maçlar (tüm sunucular; zaman aşımı taraması).
     * @param {string} before ISO 8601
     * @returns {{ guildId: string, id: number }[]}
     */
    staleActive(before) {
      return selectStaleActive.all(before);
    },

    /**
     * Verilen andan sonra kurulmuş maçların osu! lobi ID'leri, en yeni önce (açılış temizliği).
     * @param {string} since ISO 8601
     * @param {number} limit
     * @returns {number[]}
     */
    recentLobbyIds(since, limit) {
      return selectRecentLobbies.all(since, limit).map((r) => r.lobbyId);
    },

    /**
     * `/gecmis`: oyuncunun tamamlanmış eşleştirme maçları, en yeni önce, sayfalı.
     * @param {string} guildId
     * @param {number} playerId
     * @param {import('./ratingRepository.js').Mode | null} mode null: tüm modlar
     * @param {import('../pagination.js').PageOptions} [options]
     * @returns {import('../pagination.js').Page<RankedHistoryRow>}
     */
    historyPage(guildId, playerId, mode, options) {
      const { page, pageSize, limit, offset } = normalizePage(options);
      const params = { guildId, playerId, mode: mode ?? null };
      const items = selectHistory
        .all({ ...params, limit, offset })
        .map((row) => ({ ...row, won: row.won === 1 }));
      return { items, total: selectHistoryCount.get(params).n, page, pageSize };
    },
  };
}
