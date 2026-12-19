/**
 * Yetki kontrolleri (docs/yetki-matrisi.md). Her yönetim komutunun ve butonunun başında
 * SUNUCU TARAFINDA çağrılır (turnuva yönetimi servis katmanında, turnuva okunduktan sonra); Discord'da komutu gizlemek (`setDefaultMemberPermissions`)
 * yalnızca görünümdür ve yetki kontrolü sayılmaz.
 *
 * İzinler etkileşim anındaki üye bilgisinden (`interaction.member`) okunur. Üye, botun önbelleğine
 * göre iki biçimde gelebilir; ikisi de desteklenir:
 * - GuildMember: `permissions` PermissionsBitField
 * - API üyesi:   `permissions` sayısal metin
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
 * Sunucu yöneticisi: Discord'da "Sunucuyu Yönet" (ManageGuild) iznine sahip üye.
 * Yönetici (Administrator) izni ManageGuild'i de kapsar.
 * @param {AnyMember} member
 * @returns {boolean}
 */
export function isGuildAdmin(member) {
  return permissionsOf(member)?.has(PermissionFlagsBits.ManageGuild) ?? false;
}

/**
 * Turnuva yöneticisi (organizatör rolü yoktur): turnuvayı **açan kişi** veya sunucu yöneticisi.
 * @param {{ createdBy: string }} tournament
 * @param {{ id: string, isAdmin: boolean }} actor `isAdmin`: `isGuildAdmin(interaction.member)`
 * @returns {boolean}
 */
export function isTournamentManager(tournament, actor) {
  return actor.isAdmin || tournament.createdBy === actor.id;
}

/**
 * @param {{ createdBy: string }} tournament
 * @param {{ id: string, isAdmin: boolean }} actor
 * @throws {UserError} Turnuvayı açan kişi veya sunucu yöneticisi değilse
 */
export function requireTournamentManager(tournament, actor) {
  if (!isTournamentManager(tournament, actor)) {
    throw new UserError(
      `Bu turnuvayı yalnızca onu açan kişi (<@${tournament.createdBy}>) ve sunucu yöneticileri yönetebilir.`,
      'Turnuvayla ilgili bir sorun varsa turnuvayı açan kişiye yaz.',
    );
  }
}

/**
 * Etkileşimi yapan kişi: kimliği ve "Sunucuyu Yönet" izni (her çağrıda yeniden okunur).
 * @param {{ guildId: string | null, member: AnyMember, user: { id: string } }} interaction
 * @returns {{ id: string, isAdmin: boolean }}
 * @throws {UserError} Sunucu dışında
 */
export function actorOf(interaction) {
  requireGuild(interaction);
  return { id: interaction.user.id, isAdmin: isGuildAdmin(interaction.member) };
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
