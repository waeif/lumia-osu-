/**
 * /profil iş kuralları: oyuncunun osu! bilgileri (veritabanı önbelleği, 5 dk'dan eskiyse osu!'dan
 * yenilenir) + bu sunucudaki mod bazlı (1v1, 2v2) ELO, sıra ve galibiyet/mağlubiyet.
 *
 * osu! yanıt vermezse profil hata vermez: son kaydedilen osu! bilgileri "güncel olmayabilir"
 * notuyla gösterilir (ELO ve maç bilgisi zaten bizim veritabanımızda).
 */
import { UserError } from '../lib/errors.js';
import { logger as defaultLogger } from '../lib/logger.js';
import { MODES } from '../db/repositories/ratingRepository.js';
import { OsuApiError, PROFILE_CACHE_TTL_MS } from './osuApi.js';

/**
 * @typedef {object} ProfileView
 * @property {string} discordId
 * @property {number} osuUserId
 * @property {string} username
 * @property {string | null} countryCode
 * @property {number | null} osuRank
 * @property {number | null} pp
 * @property {string | null} avatarUrl
 * @property {string | null} syncedAt osu! bilgilerinin son güncellendiği zaman (ISO 8601)
 * @property {boolean} stale true: osu! yanıt vermedi, son kaydedilen bilgiler gösteriliyor
 * @property {Record<import('../db/repositories/ratingRepository.js').Mode, import('../db/repositories/ratingRepository.js').PlayerRating>} ratings
 *   Bu sunucudaki her modun ELO'su
 */

/**
 * @param {object} deps
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {ReturnType<typeof import('./osuApi.js').createOsuApi>} deps.osuApi
 * @param {() => number} [deps.now]
 * @param {import('pino').Logger} [deps.logger]
 */
export function createProfileService({ repos, osuApi, now = Date.now, logger = defaultLogger }) {
  /** @param {import('../db/repositories/playerRepository.js').Player} player */
  const needsRefresh = (player) =>
    !player.osuSyncedAt || now() - Date.parse(player.osuSyncedAt) >= PROFILE_CACHE_TTL_MS;

  return {
    /**
     * @param {object} input
     * @param {string} input.discordId Profili gösterilecek kişi
     * @param {string} input.guildId ELO bu sunucuya göre gösterilir
     * @param {boolean} input.isSelf Komutu kullanan kişinin kendisi mi (hata mesajı için)
     * @param {() => Promise<unknown>} [input.beforeFetch] osu! isteğinden hemen önce çağrılır
     *   (komut burada "Lumia düşünüyor…" gösterir). Önbellek tazeyse hiç çağrılmaz.
     * @returns {Promise<ProfileView>}
     * @throws {UserError} osu! hesabı bağlı değilse
     */
    async getProfile({ discordId, guildId, isSelf, beforeFetch }) {
      let player = repos.players.findByDiscordId(discordId);
      if (!player || player.osuUserId === null) {
        throw isSelf
          ? new UserError(
              'Henüz bağlı bir osu! hesabın yok.',
              'İlk adım: `/hesap bagla` ile osu! hesabını bağla.',
            )
          : new UserError(
              'Bu kullanıcı henüz osu! hesabını bağlamamış.',
              'Hesabını bağlaması için `/hesap bagla` komutunu kullanmasını iste.',
            );
      }

      let stale = false;
      if (needsRefresh(player)) {
        await beforeFetch?.();
        try {
          const profile = await osuApi.getUser(String(player.osuUserId));
          repos.players.updateOsuProfile(player.id, profile, new Date(now()).toISOString());
          player = repos.players.findById(player.id);
        } catch (error) {
          if (!(error instanceof OsuApiError)) throw error;
          logger.warn(
            { kind: error.kind, osuUserId: player.osuUserId },
            'osu! profili yenilenemedi, kayıtlı bilgiler gösteriliyor',
          );
          stale = true;
        }
      }

      return {
        discordId: player.discordId,
        osuUserId: player.osuUserId,
        username: player.osuUsername,
        countryCode: player.osuCountryCode,
        osuRank: player.osuRank,
        pp: player.osuPp,
        avatarUrl: player.osuAvatarUrl,
        syncedAt: player.osuSyncedAt,
        stale,
        ratings: Object.fromEntries(
          MODES.map((mode) => [mode, repos.ratings.getOrDefault(guildId, player.id, mode)]),
        ),
      };
    },
  };
}
