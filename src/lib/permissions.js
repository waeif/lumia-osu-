/**
 * Yetki kontrolleri (docs/yetki-matrisi.md). Her yönetim komutunun ve butonunun başında
 * SUNUCU TARAFINDA çağrılır; Discord'da komutu gizlemek (`setDefaultMemberPermissions`)
 * yalnızca görünümdür ve yetki kontrolü sayılmaz.
 *
 * Roller etkileşim anındaki üye bilgisinden (`interaction.member`) okunur. Üye, botun önbelleğine
 * göre iki biçimde gelebilir; ikisi de desteklenir:
 * - GuildMember: `permissions` PermissionsBitField, `roles.cache` Collection
 * - API üyesi:   `permissions` sayısal metin, `roles` rol kimliği dizisi
 */
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { UserError } from './errors.js';

/**
 * @typedef {import('discord.js').GuildMember | import('discord.js').APIInteractionGuildMember | null | undefined} AnyMember
 */

/**
 * @param {AnyMember} member
 * @returns {PermissionsBitField | null}
 */
function permissionsOf(member) {
  const raw = member?.permissions;
  if (raw instanceof PermissionsBitField) return raw;
  if (typeof raw === 'string' && /^\d+$/.test(raw)) return new PermissionsBitField(BigInt(raw));
  return null;
}

/**
 * @param {AnyMember} member
 * @param {string} roleId
 * @returns {boolean}
 */
function hasRole(member, roleId) {
  const roles = member?.roles;
  if (Array.isArray(roles)) return roles.includes(roleId);
  return Boolean(roles?.cache?.has(roleId));
}

/**
 * Sunucu yöneticisi: Discord'da "Sunucuyu Yönet" (ManageGuild) iznine sahip üye.
 * Yönetici (Administrator) izni ManageGuild'i de kapsar.
 * @param {AnyMember} member
 * @returns {boolean}
 */
export function isGuildAdmin(member) {
  return permissionsOf(member)?.has(PermissionFlagsBits.ManageGuild) ?? false;
}

/**
 * Organizatör: sunucu yöneticisi **veya** `guild_settings.organizer_role_id` rolüne sahip üye.
 * Rol ayarlanmamışsa yalnızca sunucu yöneticileri organizatördür.
 * @param {AnyMember} member
 * @param {{ organizerRoleId: string | null } | undefined} settings
 * @returns {boolean}
 */
export function isOrganizer(member, settings) {
  if (isGuildAdmin(member)) return true;
  const roleId = settings?.organizerRoleId;
  return Boolean(roleId) && hasRole(member, roleId);
}

/**
 * Komut bir sunucuda kullanılmadıysa reddeder.
 * @param {{ guildId: string | null, member: AnyMember }} interaction
 * @throws {UserError}
 */
export function requireGuild(interaction) {
  if (!interaction.guildId || !interaction.member) {
    throw new UserError(
      'Bu komut yalnızca bir sunucuda kullanılabilir.',
      'Komutu Lumia’nın bulunduğu sunucudaki bir kanalda kullan.',
    );
  }
}

/**
 * @param {{ guildId: string | null, member: AnyMember }} interaction
 * @throws {UserError} Sunucu dışında veya "Sunucuyu Yönet" izni yoksa
 */
export function requireGuildAdmin(interaction) {
  requireGuild(interaction);
  if (!isGuildAdmin(interaction.member)) {
    throw new UserError(
      'Bu işlem için **Sunucuyu Yönet** iznin olmalı.',
      'Bir sunucu yöneticisinden bu ayarı yapmasını iste.',
    );
  }
}

/**
 * @param {{ guildId: string | null, member: AnyMember }} interaction
 * @param {{ organizerRoleId: string | null } | undefined} settings
 * @throws {UserError} Sunucu dışında veya organizatör değilse
 */
export function requireOrganizer(interaction, settings) {
  requireGuild(interaction);
  if (!isOrganizer(interaction.member, settings)) {
    throw new UserError(
      'Bu işlemi yalnızca turnuva organizatörleri yapabilir.',
      'Organizatör rolünü almak için bir sunucu yöneticisine başvur.',
    );
  }
}
