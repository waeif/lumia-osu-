/**
 * guild_settings tablosu — sunucu ayarları.
 * Satır yoksa varsayılanlar geçerlidir: organizatör = yalnızca "Sunucuyu Yönet" izni olanlar,
 * duyuru kanalı = komutun kullanıldığı kanal.
 */

/**
 * @typedef {object} GuildSettings
 * @property {string} guildId
 * @property {string | null} organizerRoleId
 * @property {string | null} registrationChannelId
 * @property {string} updatedBy
 * @property {string} updatedAt
 */

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createGuildSettingsRepository(db) {
  const select = db.prepare(`
    SELECT guild_id                AS guildId,
           organizer_role_id       AS organizerRoleId,
           registration_channel_id AS registrationChannelId,
           updated_by              AS updatedBy,
           updated_at              AS updatedAt
      FROM guild_settings
     WHERE guild_id = ?`);
  const upsertOrganizerRole = db.prepare(`
    INSERT INTO guild_settings (guild_id, organizer_role_id, updated_by, updated_at)
    VALUES (@guildId, @value, @actorId, @now)
    ON CONFLICT (guild_id) DO UPDATE
       SET organizer_role_id = excluded.organizer_role_id,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
  const upsertRegistrationChannel = db.prepare(`
    INSERT INTO guild_settings (guild_id, registration_channel_id, updated_by, updated_at)
    VALUES (@guildId, @value, @actorId, @now)
    ON CONFLICT (guild_id) DO UPDATE
       SET registration_channel_id = excluded.registration_channel_id,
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
     * @param {string | null} roleId null: organizatör rolü kaldırılır
     * @param {string} actorId Değişikliği yapan Discord kullanıcısı
     * @param {string} [now]
     */
    setOrganizerRole(guildId, roleId, actorId, now = new Date().toISOString()) {
      upsertOrganizerRole.run({ guildId, value: roleId, actorId, now });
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
  };
}
