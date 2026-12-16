/**
 * players tablosu — Discord kullanıcısı ↔ osu! hesabı (sunucudan bağımsız).
 * Hazır ifadeler fabrika fonksiyonu içinde bir kez derlenir ve tekrar kullanılır.
 */
import { isUniqueViolation } from '../errors.js';

/**
 * @typedef {object} Player
 * @property {number} id
 * @property {string} discordId
 * @property {number | null} osuUserId NULL = osu! hesabı bağlı değil
 * @property {string | null} osuUsername
 * @property {string | null} osuCountryCode
 * @property {number | null} osuRank
 * @property {number | null} osuPp
 * @property {string | null} osuAvatarUrl
 * @property {string | null} osuSyncedAt
 * @property {string | null} verifyCode
 * @property {number | null} verifyOsuUserId
 * @property {string | null} verifyExpiresAt
 * @property {number} verifyAttempts
 * @property {string | null} linkedAt
 * @property {string} createdAt
 */

/**
 * osu! API'den gelen profil bilgisi (Faz 4'te `services/osuApi.js` üretir).
 * @typedef {object} OsuProfile
 * @property {number} osuUserId
 * @property {string} username
 * @property {string | null} countryCode İki harfli ülke kodu (ör. "TR")
 * @property {number | null} rank Global rank (etkin değilse null)
 * @property {number | null} pp
 * @property {string | null} avatarUrl
 */

const PLAYER_COLUMNS = `
  id,
  discord_id         AS discordId,
  osu_user_id        AS osuUserId,
  osu_username       AS osuUsername,
  osu_country_code   AS osuCountryCode,
  osu_rank           AS osuRank,
  osu_pp             AS osuPp,
  osu_avatar_url     AS osuAvatarUrl,
  osu_synced_at      AS osuSyncedAt,
  verify_code        AS verifyCode,
  verify_osu_user_id AS verifyOsuUserId,
  verify_expires_at  AS verifyExpiresAt,
  verify_attempts    AS verifyAttempts,
  linked_at          AS linkedAt,
  created_at         AS createdAt`;

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createPlayerRepository(db) {
  const selectByDiscordId = db.prepare(
    `SELECT ${PLAYER_COLUMNS} FROM players WHERE discord_id = ?`,
  );
  const selectById = db.prepare(`SELECT ${PLAYER_COLUMNS} FROM players WHERE id = ?`);
  const selectByOsuUserId = db.prepare(
    `SELECT ${PLAYER_COLUMNS} FROM players WHERE osu_user_id = ?`,
  );
  const insertIfMissing = db.prepare(
    'INSERT INTO players (discord_id) VALUES (?) ON CONFLICT (discord_id) DO NOTHING',
  );
  const updateVerification = db.prepare(`
    UPDATE players
       SET verify_code = @code, verify_osu_user_id = @osuUserId,
           verify_expires_at = @expiresAt, verify_attempts = 0
     WHERE id = @playerId`);
  const updateIncrementAttempts = db.prepare(`
    UPDATE players SET verify_attempts = verify_attempts + 1
     WHERE id = ? RETURNING verify_attempts AS verifyAttempts`);
  const updateClearVerification = db.prepare(`
    UPDATE players
       SET verify_code = NULL, verify_osu_user_id = NULL, verify_expires_at = NULL, verify_attempts = 0
     WHERE id = ?`);
  const updateLink = db.prepare(`
    UPDATE players
       SET osu_user_id = @osuUserId, osu_username = @username, osu_country_code = @countryCode,
           osu_rank = @rank, osu_pp = @pp, osu_avatar_url = @avatarUrl,
           osu_synced_at = @now, linked_at = @now,
           verify_code = NULL, verify_osu_user_id = NULL, verify_expires_at = NULL, verify_attempts = 0
     WHERE id = @playerId`);
  const updateUnlink = db.prepare(`
    UPDATE players
       SET osu_user_id = NULL, osu_username = NULL, osu_country_code = NULL, osu_rank = NULL,
           osu_pp = NULL, osu_avatar_url = NULL, osu_synced_at = NULL, linked_at = NULL
     WHERE id = ? AND osu_user_id IS NOT NULL`);
  const updateProfile = db.prepare(`
    UPDATE players
       SET osu_username = @username, osu_country_code = @countryCode, osu_rank = @rank,
           osu_pp = @pp, osu_avatar_url = @avatarUrl, osu_synced_at = @now
     WHERE id = @playerId AND osu_user_id = @osuUserId`);

  /** @param {OsuProfile} profile */
  const profileParams = (profile) => ({
    osuUserId: profile.osuUserId,
    username: profile.username,
    countryCode: profile.countryCode ?? null,
    rank: profile.rank ?? null,
    pp: profile.pp ?? null,
    avatarUrl: profile.avatarUrl ?? null,
  });

  return {
    /**
     * @param {string} discordId
     * @returns {Player | undefined}
     */
    findByDiscordId(discordId) {
      return selectByDiscordId.get(discordId);
    },

    /**
     * @param {number} id
     * @returns {Player | undefined}
     */
    findById(id) {
      return selectById.get(id);
    },

    /**
     * Bu osu! hesabına bağlı oyuncu (hesap bağlama çakışma kontrolü için).
     * @param {number} osuUserId
     * @returns {Player | undefined}
     */
    findByOsuUserId(osuUserId) {
      return selectByOsuUserId.get(osuUserId);
    },

    /**
     * Discord kullanıcısının oyuncu kaydını döndürür; yoksa oluşturur.
     * @param {string} discordId
     * @returns {Player}
     */
    getOrCreate(discordId) {
      insertIfMissing.run(discordId);
      return selectByDiscordId.get(discordId);
    },

    /**
     * Bekleyen doğrulamayı kaydeder (öncekinin üzerine yazar, deneme sayısını sıfırlar).
     * @param {number} playerId
     * @param {{ code: string, osuUserId: number, expiresAt: string }} verification
     * @returns {boolean} Oyuncu bulunduysa true
     */
    setVerification(playerId, { code, osuUserId, expiresAt }) {
      return updateVerification.run({ playerId, code, osuUserId, expiresAt }).changes === 1;
    },

    /**
     * Başarısız doğrulama denemesini sayar.
     * @param {number} playerId
     * @returns {number | undefined} Yeni deneme sayısı (oyuncu yoksa undefined)
     */
    incrementVerifyAttempts(playerId) {
      return updateIncrementAttempts.get(playerId)?.verifyAttempts;
    },

    /** @param {number} playerId */
    clearVerification(playerId) {
      updateClearVerification.run(playerId);
    },

    /**
     * osu! hesabını bağlar ve bekleyen doğrulamayı temizler.
     * @param {number} playerId
     * @param {OsuProfile} profile
     * @param {string} [now] ISO 8601 zaman (testler için)
     * @returns {boolean} false: bu osu! hesabı başka bir Discord hesabına bağlı
     */
    linkOsuAccount(playerId, profile, now = new Date().toISOString()) {
      try {
        return updateLink.run({ playerId, now, ...profileParams(profile) }).changes === 1;
      } catch (error) {
        if (isUniqueViolation(error)) return false;
        throw error;
      }
    },

    /**
     * osu! bağlantısını kaldırır. Sunucu ELO'su ve maç geçmişi korunur.
     * @param {number} playerId
     * @returns {boolean} false: zaten bağlı değildi
     */
    unlinkOsuAccount(playerId) {
      return updateUnlink.run(playerId).changes === 1;
    },

    /**
     * Profil önbelleğini yeniler. Yalnızca hâlâ aynı osu! hesabı bağlıysa yazar.
     * @param {number} playerId
     * @param {OsuProfile} profile
     * @param {string} [now] ISO 8601 zaman (testler için)
     * @returns {boolean}
     */
    updateOsuProfile(playerId, profile, now = new Date().toISOString()) {
      return updateProfile.run({ playerId, now, ...profileParams(profile) }).changes === 1;
    },
  };
}
