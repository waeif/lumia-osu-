/**
 * guild_settings tablosu — sunucu ayarları.
 * Satır yoksa varsayılanlar geçerlidir: duyuru kanalı = komutun kullanıldığı kanal.
 * (`organizer_role_id` kolonu Faz 6'dan beri kullanılmaz: organizatör rolü kaldırıldı, turnuvayı
 * açan kişi ve sunucu yöneticileri yönetir.)
 */

/**
 * @typedef {object} GuildSettings
 * @property {string} guildId
 * @property {string | null} registrationChannelId
 * @property {string | null} matchmakingChannelId Eşleşme duyuruları (Faz 7)
 * @property {string} updatedBy
 * @property {string} updatedAt
 */

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createGuildSettingsRepository(db) {
  const select = db.prepare(`
    SELECT guild_id                AS guildId,
           registration_channel_id AS registrationChannelId,
           matchmaking_channel_id  AS matchmakingChannelId,
           updated_by              AS updatedBy,
           updated_at              AS updatedAt
      FROM guild_settings
     WHERE guild_id = ?`);
  const upsertRegistrationChannel = db.prepare(`
    INSERT INTO guild_settings (guild_id, registration_channel_id, updated_by, updated_at)
    VALUES (@guildId, @value, @actorId, @now)
    ON CONFLICT (guild_id) DO UPDATE
       SET registration_channel_id = excluded.registration_channel_id,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`);

  const upsertMatchmakingChannel = db.prepare(`
    INSERT INTO guild_settings (guild_id, matchmaking_channel_id, updated_by, updated_at)
    VALUES (@guildId, @value, @actorId, @now)
    ON CONFLICT (guild_id) DO UPDATE
       SET matchmaking_channel_id = excluded.matchmaking_channel_id,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`);

  return {
    /**
     * @param {string} guildId
     * @returns {GuildSettings | undefined} Ayar yapılmamışsa undefined
     */
    get(guildId) {
      return select.get(guildId);
    },

    /**
     * @param {string} guildId
     * @param {string | null} channelId null: duyurular komutun kullanıldığı kanala gider
     * @param {string} actorId
     * @param {string} [now]
     */
    setRegistrationChannel(guildId, channelId, actorId, now = new Date().toISOString()) {
      upsertRegistrationChannel.run({ guildId, value: channelId, actorId, now });
    },

    /**
     * @param {string} guildId
     * @param {string | null} channelId null: eşleşme duyurusu kuyruğa girilen kanala gider
     * @param {string} actorId
     * @param {string} [now]
     */
    setMatchmakingChannel(guildId, channelId, actorId, now = new Date().toISOString()) {
      upsertMatchmakingChannel.run({ guildId, value: channelId, actorId, now });
    },
  };
}
