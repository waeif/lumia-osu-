/**
 * matches tablosu — okuma sorguları ve sonuç dışı durum geçişleri.
 *
 * Maçların oluşturulması (eşleşme ağacı) ve sonucun kesinleşmesi (kazananın sonraki tura
 * yazılması, ELO, turnuvanın bitmesi) birden çok tabloyu değiştirdiği için burada değil,
 * `src/db/transactions.js` içinde tek transaction olarak yapılır.
 */
import { normalizePage } from '../pagination.js';

/** @typedef {'bekliyor' | 'bildirildi' | 'itiraz' | 'onaylandi' | 'duzeltildi' | 'bay'} MatchStatus */

/**
 * Oyuncu ve turnuva bilgileriyle birlikte maç.
 * @typedef {object} MatchDetail
 * @property {number} id
 * @property {number} tournamentId
 * @property {string} tournamentName
 * @property {number} bestOf
 * @property {string} guildId
 * @property {number} round
 * @property {number} position
 * @property {number | null} player1Id
 * @property {string | null} player1DiscordId
 * @property {string | null} player1Name osu! kullanıcı adı
 * @property {number | null} player2Id
 * @property {string | null} player2DiscordId
 * @property {string | null} player2Name
 * @property {number | null} winnerId
 * @property {number | null} player1Score
 * @property {number | null} player2Score
 * @property {MatchStatus} status
 * @property {number | null} nextMatchId
 * @property {number | null} nextSlot
 * @property {string | null} confirmedBy
 * @property {string | null} confirmedAt
 */

/**
 * @typedef {object} MatchHistoryRow
 * @property {number} matchId
 * @property {number} tournamentId
 * @property {string} tournamentName
 * @property {number} round
 * @property {number | null} opponentId
 * @property {string | null} opponentName
 * @property {boolean} won
 * @property {number | null} ownScore
 * @property {number | null} opponentScore
 * @property {number | null} eloChange Bu maçtaki toplam ELO değişimi (düzeltmeler dahil)
 * @property {string | null} confirmedAt
 */

/** Sonuç dışı durumlar: yalnızca bunlara `transitionStatus` ile geçilebilir. */
const NON_RESULT_STATUSES = new Set(['bekliyor', 'bildirildi', 'itiraz']);

/** Geçmişte gösterilen (kesinleşmiş, oynanmış) maçlar. `bay` oynanmadığı için yok. */
const FINISHED_STATUSES = JSON.stringify(['onaylandi', 'duzeltildi']);

const MATCH_DETAIL_SELECT = `
  SELECT m.id,
         m.tournament_id  AS tournamentId,
         t.name           AS tournamentName,
         t.best_of        AS bestOf,
         m.guild_id       AS guildId,
         m.round,
         m.position,
         m.player1_id     AS player1Id,
         p1.discord_id    AS player1DiscordId,
         p1.osu_username  AS player1Name,
         m.player2_id     AS player2Id,
         p2.discord_id    AS player2DiscordId,
         p2.osu_username  AS player2Name,
         m.winner_id      AS winnerId,
         m.player1_score  AS player1Score,
         m.player2_score  AS player2Score,
         m.status,
         m.next_match_id  AS nextMatchId,
         m.next_slot      AS nextSlot,
         m.confirmed_by   AS confirmedBy,
         m.confirmed_at   AS confirmedAt
    FROM matches m
    JOIN tournaments t   ON t.id = m.tournament_id
    LEFT JOIN players p1 ON p1.id = m.player1_id
    LEFT JOIN players p2 ON p2.id = m.player2_id`;

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createMatchRepository(db) {
  const selectById = db.prepare(`${MATCH_DETAIL_SELECT} WHERE m.guild_id = ? AND m.id = ?`);
  const selectByTournament = db.prepare(`
    ${MATCH_DETAIL_SELECT}
     WHERE m.guild_id = @guildId AND m.tournament_id = @tournamentId
       AND (@round IS NULL OR m.round = @round)
     ORDER BY m.round, m.position`);
  // Otomatik tamamlama: iki oyuncusu da belli olan maçlar; playerId verilirse yalnızca onun maçları.
  const selectForAutocomplete = db.prepare(`
    SELECT m.id, t.name AS tournamentName, m.round, m.position, m.status,
           p1.osu_username AS player1Name, p2.osu_username AS player2Name
      FROM matches m
      JOIN tournaments t ON t.id = m.tournament_id
      JOIN players p1    ON p1.id = m.player1_id
      JOIN players p2    ON p2.id = m.player2_id
     WHERE m.guild_id = @guildId
       AND m.status IN (SELECT value FROM json_each(@statuses))
       AND (@playerId IS NULL OR @playerId IN (m.player1_id, m.player2_id))
     ORDER BY m.tournament_id DESC, m.round, m.position
     LIMIT 25`);
  // /sonuc önerileri: oyuncunun kendi maçları VE (managerId/all ile) yönettiği turnuvaların maçları.
  const selectForResult = db.prepare(`
    SELECT m.id, m.tournament_id AS tournamentId, t.name AS tournamentName, m.round, m.position,
           m.status, p1.osu_username AS player1Name, p2.osu_username AS player2Name,
           (SELECT MAX(x.round) FROM matches x WHERE x.tournament_id = m.tournament_id) AS rounds
      FROM matches m
      JOIN tournaments t ON t.id = m.tournament_id
      JOIN players p1    ON p1.id = m.player1_id
      JOIN players p2    ON p2.id = m.player2_id
     WHERE m.guild_id = @guildId
       AND m.status IN (SELECT value FROM json_each(@statuses))
       AND t.status IN (SELECT value FROM json_each(@tournamentStatuses))
       AND (@all = 1
            OR (@playerId IS NOT NULL AND @playerId IN (m.player1_id, m.player2_id))
            OR (@managerId IS NOT NULL AND t.created_by = @managerId))
     ORDER BY m.tournament_id DESC, m.round DESC, m.position
     LIMIT @limit`);
  const selectHistory = db.prepare(`
    SELECT m.id            AS matchId,
           m.tournament_id AS tournamentId,
           t.name          AS tournamentName,
           m.round,
           CASE WHEN m.player1_id = @playerId THEN m.player2_id ELSE m.player1_id END AS opponentId,
           opp.osu_username AS opponentName,
           m.winner_id = @playerId AS won,
           CASE WHEN m.player1_id = @playerId THEN m.player1_score ELSE m.player2_score END AS ownScore,
           CASE WHEN m.player1_id = @playerId THEN m.player2_score ELSE m.player1_score END AS opponentScore,
           (SELECT SUM(rh.delta) FROM rating_history rh
             WHERE rh.match_id = m.id AND rh.player_id = @playerId) AS eloChange,
           m.confirmed_at AS confirmedAt
      FROM matches m
      JOIN tournaments t   ON t.id = m.tournament_id
      LEFT JOIN players opp
        ON opp.id = CASE WHEN m.player1_id = @playerId THEN m.player2_id ELSE m.player1_id END
     WHERE m.guild_id = @guildId
       AND @playerId IN (m.player1_id, m.player2_id)
       AND m.status IN (SELECT value FROM json_each(@finished))
     ORDER BY m.confirmed_at DESC, m.id DESC
     LIMIT @limit OFFSET @offset`);
  const selectHistoryCount = db.prepare(`
    SELECT COUNT(*) AS n FROM matches m
     WHERE m.guild_id = @guildId
       AND @playerId IN (m.player1_id, m.player2_id)
       AND m.status IN (SELECT value FROM json_each(@finished))`);
  const updateStatus = db.prepare(`
    UPDATE matches SET status = @to
     WHERE guild_id = @guildId AND id = @id
       AND status IN (SELECT value FROM json_each(@from))`);

  return {
    /**
     * @param {string} guildId
     * @param {number} id
     * @returns {MatchDetail | undefined}
     */
    findById(guildId, id) {
      return selectById.get(guildId, id);
    },

    /**
     * Eşleşme ağacı (`/eslesmeler`): tur ve sıra düzeninde.
     * @param {string} guildId
     * @param {number} tournamentId
     * @param {number | null} [round] Verilmezse tüm turlar
     * @returns {MatchDetail[]}
     */
    listByTournament(guildId, tournamentId, round = null) {
      return selectByTournament.all({ guildId, tournamentId, round });
    },

    /**
     * `/sonuc` komutlarının maç otomatik tamamlaması (en fazla 25).
     * @param {string} guildId
     * @param {MatchStatus[]} statuses
     * @param {number | null} [playerId] Verilirse yalnızca bu oyuncunun maçları (organizatör için null)
     * @returns {{ id: number, tournamentName: string, round: number, position: number, status: MatchStatus, player1Name: string | null, player2Name: string | null }[]}
     */
    listForAutocomplete(guildId, statuses, playerId = null) {
      return selectForAutocomplete.all({
        guildId,
        statuses: JSON.stringify(statuses),
        playerId,
      });
    },

    /**
     * `/sonuc` maç önerileri. Yetki DEĞİLDİR: seçilen maç komutta yeniden kontrol edilir.
     * @param {string} guildId
     * @param {object} filter
     * @param {MatchStatus[]} filter.statuses
     * @param {import('./tournamentRepository.js').TournamentStatus[]} filter.tournamentStatuses
     * @param {number | null} [filter.playerId] Bu oyuncunun maçları
     * @param {string | null} [filter.managerId] Bu kişinin açtığı turnuvaların maçları
     * @param {boolean} [filter.all] Sunucudaki tüm maçlar (sunucu yöneticisi)
     * @param {number} [filter.limit] En fazla kaç satır (varsayılan 100; metin araması JS'de yapılır)
     * @returns {{ id: number, tournamentId: number, tournamentName: string, round: number, position: number, status: MatchStatus, player1Name: string | null, player2Name: string | null, rounds: number }[]}
     */
    listForResult(
      guildId,
      { statuses, tournamentStatuses, playerId = null, managerId = null, all = false, limit = 100 },
    ) {
      return selectForResult.all({
        guildId,
        statuses: JSON.stringify(statuses),
        tournamentStatuses: JSON.stringify(tournamentStatuses),
        playerId,
        managerId,
        all: all ? 1 : 0,
        limit,
      });
    },

    /**
     * `/gecmis`: oyuncunun bu sunucudaki kesinleşmiş maçları, en yeni önce, sayfalı.
     * @param {string} guildId
     * @param {number} playerId
     * @param {import('../pagination.js').PageOptions} [options]
     * @returns {import('../pagination.js').Page<MatchHistoryRow>}
     */
    historyPage(guildId, playerId, options) {
      const { page, pageSize, limit, offset } = normalizePage(options);
      const params = { guildId, playerId, finished: FINISHED_STATUSES };
      const items = selectHistory
        .all({ ...params, limit, offset })
        .map((row) => ({ ...row, won: row.won === 1 }));
      return { items, total: selectHistoryCount.get(params).n, page, pageSize };
    },

    /**
     * Sonuç dışı durum geçişi (ör. bekliyor → bildirildi, bildirildi → itiraz).
     * Yalnızca şu anki durum `from` içindeyse değişir.
     * @param {string} guildId
     * @param {number} id
     * @param {MatchStatus[]} from
     * @param {'bekliyor' | 'bildirildi' | 'itiraz'} to
     * @returns {boolean}
     * @throws {Error} `to` bir sonuç durumuysa (onaylandi/duzeltildi/bay → transactions.js kullanılmalı)
     */
    transitionStatus(guildId, id, from, to) {
      if (!NON_RESULT_STATUSES.has(to)) {
        throw new Error(`Maç sonucu transitionStatus ile yazılamaz: "${to}"`);
      }
      return updateStatus.run({ guildId, id, from: JSON.stringify(from), to }).changes === 1;
    },
  };
}
