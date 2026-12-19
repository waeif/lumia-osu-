import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import {
  isGuildAdmin,
  isOrganizer,
  requireGuild,
  requireGuildAdmin,
  requireOrganizer,
} from '../../src/lib/permissions.js';

const GUILD = '111111111111111111';
const ORG_ROLE = '500000000000000001';
const OTHER_ROLE = '500000000000000002';

/** GuildMember biçimi (önbellekteki üye). */
function guildMember({ perms = [], roles = [] } = {}) {
  return {
    permissions: new PermissionsBitField(perms),
    roles: { cache: new Map(roles.map((id) => [id, { id }])) },
  };
}

/** API üyesi biçimi (önbellekte olmayan üye): izinler sayısal metin, roller dizi. */
function apiMember({ perms = [], roles = [] } = {}) {
  return { permissions: new PermissionsBitField(perms).bitfield.toString(), roles };
}

describe('isGuildAdmin', () => {
  it.each([
    ['GuildMember', guildMember],
    ['API üyesi', apiMember],
  ])('%s: ManageGuild izni varsa true, yoksa false', (_name, make) => {
    expect(isGuildAdmin(make({ perms: [PermissionFlagsBits.ManageGuild] }))).toBe(true);
    expect(isGuildAdmin(make({ perms: [PermissionFlagsBits.SendMessages] }))).toBe(false);
  });

  it('Administrator izni ManageGuild yerine geçer', () => {
    expect(isGuildAdmin(guildMember({ perms: [PermissionFlagsBits.Administrator] }))).toBe(true);
  });

  it('üye yoksa veya izin bilgisi bozuksa false (güvenli varsayılan)', () => {
    expect(isGuildAdmin(null)).toBe(false);
    expect(isGuildAdmin(undefined)).toBe(false);
    expect(isGuildAdmin({ permissions: 'abc', roles: [] })).toBe(false);
    expect(isGuildAdmin({ roles: [] })).toBe(false);
  });
});

describe('isOrganizer', () => {
  const settings = { organizerRoleId: ORG_ROLE };

  it.each([
    ['GuildMember', guildMember],
    ['API üyesi', apiMember],
  ])('%s: organizatör rolüne sahipse true', (_name, make) => {
    expect(isOrganizer(make({ roles: [ORG_ROLE] }), settings)).toBe(true);
    expect(isOrganizer(make({ roles: [OTHER_ROLE] }), settings)).toBe(false);
  });

  it('sunucu yöneticisi rol olmadan da organizatördür', () => {
    const admin = guildMember({ perms: [PermissionFlagsBits.ManageGuild] });
    expect(isOrganizer(admin, settings)).toBe(true);
    expect(isOrganizer(admin, undefined)).toBe(true);
  });

  it('rol ayarlanmamışsa yalnızca yöneticiler organizatördür', () => {
    expect(isOrganizer(guildMember({ roles: [ORG_ROLE] }), undefined)).toBe(false);
    expect(isOrganizer(guildMember({ roles: [ORG_ROLE] }), { organizerRoleId: null })).toBe(false);
  });

  it('üye yoksa false', () => {
    expect(isOrganizer(null, settings)).toBe(false);
  });
});

describe('require* yardımcıları', () => {
  const admin = guildMember({ perms: [PermissionFlagsBits.ManageGuild] });
  const organizer = guildMember({ roles: [ORG_ROLE] });
  const player = guildMember();

  it('requireGuild: DM veya üyesiz etkileşimi reddeder', () => {
    expect(() => requireGuild({ guildId: null, member: null })).toThrow(UserError);
    expect(() => requireGuild({ guildId: GUILD, member: null })).toThrow(UserError);
    expect(() => requireGuild({ guildId: GUILD, member: player })).not.toThrow();
  });

  it('requireGuildAdmin: organizatör rolü yetmez, ManageGuild gerekir', () => {
    expect(() => requireGuildAdmin({ guildId: GUILD, member: admin })).not.toThrow();
    expect(() => requireGuildAdmin({ guildId: GUILD, member: organizer })).toThrow(
      /Sunucuyu Yönet/,
    );
    expect(() => requireGuildAdmin({ guildId: GUILD, member: player })).toThrow(UserError);
  });

  it('requireOrganizer: rol veya yönetici kabul, diğerleri ret', () => {
    const settings = { organizerRoleId: ORG_ROLE };
    expect(() => requireOrganizer({ guildId: GUILD, member: admin }, settings)).not.toThrow();
    expect(() => requireOrganizer({ guildId: GUILD, member: organizer }, settings)).not.toThrow();
    expect(() => requireOrganizer({ guildId: GUILD, member: player }, settings)).toThrow(
      /organizatör/,
    );
  });

  it('hata mesajı bir sonraki adımı söyler', () => {
    try {
      requireGuildAdmin({ guildId: GUILD, member: player });
    } catch (error) {
      expect(error.next).toBeTruthy();
    }
    expect.assertions(1);
  });
});
