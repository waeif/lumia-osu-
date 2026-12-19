/**
 * match_reports tablosu — sonuç bildirimleri. Bir maça birden çok bildirim gelebilir
 * (ör. ters bildirim → itiraz); hiçbiri silinmez, kim neyi bildirdi kaybolmaz.
 *
 * Bu tabloda guild_id yoktur; sunucu sınırı matches.guild_id üzerinden uygulanır.
 */

/** @typedef {'beklemede' | 'kabul' | 'itiraz' | 'gecersiz'} ReportStatus */

/**
 * @typedef {object} MatchReport
 * @property {number} id
 * @property {number} matchId
 * @property {string} reporterDiscordId
 * @property {number} winnerId
 * @property {number} winnerScore
 * @property {number} loserScore
 * @property {ReportStatus} status
 * @property {string | null} respondedBy
 * @property {string | null} respondedAt
 * @property {string} createdAt
 */

/**
 * @typedef {object} NewMatchReport
 * @property {number} matchId
 * @property {string} reporterDiscordId
 * @property {number} winnerId
 * @property {number} winnerScore
 * @property {number} loserScore
 */

const REPORT_COLUMNS = `
  r.id,
  r.match_id            AS matchId,
  r.reporter_discord_id AS reporterDiscordId,
  r.winner_id           AS winnerId,
  r.winner_score        AS winnerScore,
  r.loser_score         AS loserScore,
  r.status,
  r.responded_by        AS respondedBy,
  r.responded_at        AS respondedAt,
  r.created_at          AS createdAt`;

/** Henüz sonuçlanmamış bildirimler. */
const OPEN_STATUSES = JSON.stringify(['beklemede', 'itiraz']);

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createMatchReportRepository(db) {
  // Maç bu sunucuda değilse veya kazanan maçın oyuncularından biri değilse hiçbir satır eklenmez.
  const insert = db.prepare(`
    INSERT INTO match_reports (match_id, reporter_discord_id, winner_id, winner_score, loser_score, created_at)
    SELECT m.id, @reporterDiscordId, @winnerId, @winnerScore, @loserScore, @now
      FROM matches m
     WHERE m.guild_id = @guildId AND m.id = @matchId
       AND @winnerId IN (m.player1_id, m.player2_id)`);
  const selectOpenByMatch = db.prepare(`
    SELECT ${REPORT_COLUMNS}
      FROM match_reports r
      JOIN matches m ON m.id = r.match_id
     WHERE m.guild_id = @guildId AND r.match_id = @matchId
       AND r.status IN (SELECT value FROM json_each(@open))
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT 1`);
  const selectById = db.prepare(`
    SELECT ${REPORT_COLUMNS}
      FROM match_reports r
      JOIN matches m ON m.id = r.match_id
     WHERE m.guild_id = ? AND r.id = ?`);
  const selectByMatch = db.prepare(`
    SELECT ${REPORT_COLUMNS}
      FROM match_reports r
      JOIN matches m ON m.id = r.match_id
     WHERE m.guild_id = ? AND r.match_id = ?
     ORDER BY r.created_at ASC, r.id ASC`);
  const updateStatus = db.prepare(`
    UPDATE match_reports
       SET status = @to, responded_by = @respondedBy, responded_at = @now
     WHERE id = @id
       AND status IN (SELECT value FROM json_each(@from))
       AND match_id IN (SELECT id FROM matches WHERE guild_id = @guildId)`);

  return {
    /**
     * Yeni bildirim ekler. Skor kuralları (BO'ya göre) servis katmanında doğrulanır;
     * veritabanı ayrıca kazanan skorunun kaybedenden büyük olmasını zorunlu tutar.
     * @param {string} guildId
     * @param {NewMatchReport} report
     * @param {string} [now]
     * @returns {number | null} Bildirimin kimliği; null: maç bu sunucuda yok veya kazanan maçın oyuncusu değil
     */
    create(guildId, report, now = new Date().toISOString()) {
      const result = insert.run({ guildId, now, ...report });
      return result.changes === 1 ? Number(result.lastInsertRowid) : null;
    },

    /**
     * Maçın sonuçlanmamış (beklemede veya itiraz) en son bildirimi.
     * @param {string} guildId
     * @param {number} matchId
     * @returns {MatchReport | undefined}
     */
    findPendingByMatch(guildId, matchId) {
      return selectOpenByMatch.get({ guildId, matchId, open: OPEN_STATUSES });
    },

    /**
     * Tek bildirim (sonuç butonları). Başka sunucunun bildirimi bulunmaz.
     * @param {string} guildId
     * @param {number} id
     * @returns {MatchReport | undefined}
     */
    findById(guildId, id) {
      return selectById.get(guildId, id);
    },

    /**
     * Maçın tüm bildirimleri, eskiden yeniye (organizatör itirazı incelerken).
     * @param {string} guildId
     * @param {number} matchId
     * @returns {MatchReport[]}
     */
    listByMatch(guildId, matchId) {
      return selectByMatch.all(guildId, matchId);
    },

    /**
     * Bildirimin durumunu yalnızca şu anki durum `from` içindeyse değiştirir.
     * @param {string} guildId
     * @param {number} id
     * @param {ReportStatus[]} from
     * @param {ReportStatus} to
     * @param {string} respondedBy Yanıtlayan Discord kullanıcısı
     * @param {string} [now]
     * @returns {boolean}
     */
    setStatus(guildId, id, from, to, respondedBy, now = new Date().toISOString()) {
      return (
        updateStatus.run({ guildId, id, from: JSON.stringify(from), to, respondedBy, now })
          .changes === 1
      );
    },
  };
}
