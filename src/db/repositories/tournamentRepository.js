/**
 * tournaments tablosu. Tüm sorgular guild_id ile sınırlıdır: bir sunucu başka sunucunun
 * turnuvasını göremez ve değiştiremez.
 *
 * Durum listeleri (ör. ['kayit_acik', 'kayit_kapali']) hazır ifadeye JSON dizisi olarak
 * verilir ve SQL'de `json_each` ile açılır; böylece SQL metni hiç değişmez, birleştirme yapılmaz.
 */
import { isUniqueViolation } from '../errors.js';
import { foldForSearch } from '../../lib/searchText.js';
import { canTransition } from '../../lib/tournamentStatus.js';
import { escapeLike } from '../pagination.js';

/** @typedef {'kayit_acik' | 'kayit_kapali' | 'devam_ediyor' | 'tamamlandi' | 'iptal'} TournamentStatus */

/**
 * @typedef {object} Tournament
 * @property {number} id
 * @property {string} guildId
 * @property {string} name
 * @property {string | null} description
 * @property {TournamentStatus} status
 * @property {number} maxParticipants
 * @property {number} bestOf
 * @property {number | null} rankMin
 * @property {number | null} rankMax
 * @property {string} createdBy
 * @property {string | null} announcementChannelId
 * @property {string | null} announcementMessageId
 * @property {number | null} championPlayerId
 * @property {string | null} cancelReason
 * @property {string} createdAt
 * @property {string | null} startedAt
 * @property {string | null} finishedAt
 */

/**
 * @typedef {object} NewTournament
 * @property {string} name
 * @property {string | null} [description]
 * @property {number} maxParticipants
 * @property {number} [bestOf] Varsayılan 1
 * @property {number | null} [rankMin]
 * @property {number | null} [rankMax]
 * @property {string} createdBy
 */

const TOURNAMENT_COLUMNS = `
  id,
  guild_id                AS guildId,
  name,
  description,
  status,
  max_participants        AS maxParticipants,
  best_of                 AS bestOf,
  rank_min                AS rankMin,
  rank_max                AS rankMax,
  created_by              AS createdBy,
  announcement_channel_id AS announcementChannelId,
  announcement_message_id AS announcementMessageId,
  champion_player_id      AS championPlayerId,
  cancel_reason           AS cancelReason,
  created_at              AS createdAt,
  started_at              AS startedAt,
  finished_at             AS finishedAt`;

/** Discord otomatik tamamlama en fazla 25 seçenek gösterir. */
const AUTOCOMPLETE_LIMIT = 25;

/** @param {TournamentStatus | TournamentStatus[]} statuses */
const toJsonList = (statuses) => JSON.stringify(Array.isArray(statuses) ? statuses : [statuses]);

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createTournamentRepository(db) {
  const insert = db.prepare(`
    INSERT INTO tournaments (guild_id, name, description, max_participants, best_of, rank_min, rank_max, created_by)
    VALUES (@guildId, @name, @description, @maxParticipants, @bestOf, @rankMin, @rankMax, @createdBy)`);
  const selectActiveCountByCreator = db.prepare(`
    SELECT COUNT(*) AS n FROM tournaments
     WHERE guild_id = ? AND created_by = ?
       AND status IN ('kayit_acik', 'kayit_kapali', 'devam_ediyor')`);
  const selectById = db.prepare(
    `SELECT ${TOURNAMENT_COLUMNS} FROM tournaments WHERE guild_id = ? AND id = ?`,
  );
  const selectForAutocomplete = db.prepare(`
    SELECT id, name, status
      FROM tournaments
     WHERE guild_id = @guildId
       AND status IN (SELECT value FROM json_each(@statuses))
       AND (@createdBy IS NULL OR created_by = @createdBy)
       AND lumia_fold(name) LIKE @pattern ESCAPE '\\'
     ORDER BY created_at DESC, id DESC
     LIMIT ${AUTOCOMPLETE_LIMIT}`);
  // Koşullu güncelleme: durum hâlâ beklenen değerdeyse değişir. Aynı anda iki istek gelirse
  // yalnızca biri başarılı olur (changes = 1), diğeri changes = 0 görür.
  const updateStatus = db.prepare(`
    UPDATE tournaments
       SET status = @to,
           started_at  = CASE WHEN @to = 'devam_ediyor' THEN @now ELSE started_at END,
           finished_at = CASE WHEN @to IN ('tamamlandi', 'iptal') THEN @now ELSE finished_at END
     WHERE guild_id = @guildId AND id = @id
       AND status IN (SELECT value FROM json_each(@from))`);
  const updateAnnouncement = db.prepare(`
    UPDATE tournaments
       SET announcement_channel_id = @channelId, announcement_message_id = @messageId
     WHERE guild_id = @guildId AND id = @id`);
  const updateCancel = db.prepare(`
    UPDATE tournaments
       SET status = 'iptal', cancel_reason = @reason, finished_at = @now
     WHERE guild_id = @guildId AND id = @id
       AND status NOT IN ('tamamlandi', 'iptal')`);

  return {
    /**
     * @param {string} guildId
     * @param {NewTournament} data Doğrulanmış girdi (doğrulama servis katmanında yapılır)
     * @returns {number | null} Yeni turnuvanın kimliği; null: sunucuda aynı adla aktif turnuva var
     */
    create(guildId, data) {
      try {
        const result = insert.run({
          guildId,
          name: data.name,
          description: data.description ?? null,
          maxParticipants: data.maxParticipants,
          bestOf: data.bestOf ?? 1,
          rankMin: data.rankMin ?? null,
          rankMax: data.rankMax ?? null,
          createdBy: data.createdBy,
        });
        return Number(result.lastInsertRowid);
      } catch (error) {
        if (isUniqueViolation(error)) return null;
        throw error;
      }
    },

    /**
     * @param {string} guildId
     * @param {number} id
     * @returns {Tournament | undefined} Başka sunucunun turnuvasıysa da undefined
     */
    findById(guildId, id) {
      return selectById.get(guildId, id);
    },

    /**
     * Kişinin bu sunucuda açtığı bitmemiş turnuva sayısı (kişi başı sınır için).
     * @param {string} guildId
     * @param {string} discordId
     * @returns {number}
     */
    countActiveByCreator(guildId, discordId) {
      return selectActiveCountByCreator.get(guildId, discordId).n;
    },

    /**
     * Otomatik tamamlama: ada göre arar (Türkçe harf ve büyük/küçük harf duyarsız: "kis" →
     * "Kış Kupası"), en yeni turnuvalar önce, en fazla 25 sonuç.
     * @param {string} guildId
     * @param {TournamentStatus | TournamentStatus[]} statuses
     * @param {string} [query] Kullanıcının yazdığı metin (boşsa hepsi)
     * @param {string | null} [createdBy] Verilirse yalnızca bu kişinin açtığı turnuvalar
     * @returns {{ id: number, name: string, status: TournamentStatus }[]}
     */
    listForAutocomplete(guildId, statuses, query = '', createdBy = null) {
      return selectForAutocomplete.all({
        guildId,
        statuses: toJsonList(statuses),
        createdBy,
        pattern: `%${escapeLike(foldForSearch(query.trim()))}%`,
      });
    },

    /**
     * Durumu yalnızca şu anki durum `from` içindeyse değiştirir.
     * `devam_ediyor` olunca started_at, `tamamlandi`/`iptal` olunca finished_at yazılır.
     * Kural dışı bir geçiş (ör. `iptal → kayit_acik`) istenirse hiçbir şey yazılmaz ve hata
     * fırlatılır: bu bir programlama hatasıdır, kullanıcıya uygun mesajı servis katmanı seçer.
     * @param {string} guildId
     * @param {number} id
     * @param {TournamentStatus | TournamentStatus[]} from
     * @param {TournamentStatus} to
     * @param {string} [now]
     * @returns {boolean} false: turnuva yok veya durumu beklenen değil (ör. başkası önce değiştirdi)
     */
    transitionStatus(guildId, id, from, to, now = new Date().toISOString()) {
      for (const source of Array.isArray(from) ? from : [from]) {
        if (!canTransition(source, to)) {
          throw new Error(`Kural dışı turnuva durum geçişi: ${source} → ${to}`);
        }
      }
      return updateStatus.run({ guildId, id, from: toJsonList(from), to, now }).changes === 1;
    },

    /**
     * Katıl butonlu duyuru mesajının yerini saklar (sonradan güncellemek için).
     * @param {string} guildId
     * @param {number} id
     * @param {string} channelId
     * @param {string} messageId
     * @returns {boolean}
     */
    setAnnouncement(guildId, id, channelId, messageId) {
      return updateAnnouncement.run({ guildId, id, channelId, messageId }).changes === 1;
    },

    /**
     * Bitmemiş turnuvayı iptal eder.
     * @param {string} guildId
     * @param {number} id
     * @param {string | null} reason
     * @param {string} [now]
     * @returns {boolean} false: turnuva yok, zaten bitmiş veya iptal edilmiş
     */
    cancel(guildId, id, reason, now = new Date().toISOString()) {
      return updateCancel.run({ guildId, id, reason, now }).changes === 1;
    },
  };
}
