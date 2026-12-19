import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import {
  actorOf,
  isGuildAdmin,
  isTournamentManager,
  requireGuild,
  requireGuildAdmin,
  requireTournamentManager,
} from '../../src/lib/permissions.js';

const GUILD = '111111111111111111';
const CREATOR = '300000000000000001';
const OTHER = '300000000000000002';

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

describe('isTournamentManager (organizatör rolü yok)', () => {
  const tournament = { createdBy: CREATOR };

  it('turnuvayı açan kişi yönetir', () => {
    expect(isTournamentManager(tournament, { id: CREATOR, isAdmin: false })).toBe(true);
  });

  it('sunucu yöneticisi her turnuvayı yönetir', () => {
    expect(isTournamentManager(tournament, { id: OTHER, isAdmin: true })).toBe(true);
  });

  it('başka bir oyuncu yönetemez', () => {
    expect(isTournamentManager(tournament, { id: OTHER, isAdmin: false })).toBe(false);
  });

  it('requireTournamentManager: ret mesajı açan kişiyi ve sonraki adımı söyler', () => {
    let error;
    try {
      requireTournamentManager(tournament, { id: OTHER, isAdmin: false });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(UserError);
    expect(error.what).toContain(`<@${CREATOR}>`);
    expect(error.next).toBeTruthy();
  });
});

describe('actorOf', () => {
  it('kimliği ve "Sunucuyu Yönet" iznini her etkileşimde okur', () => {
    const admin = guildMember({ perms: [PermissionFlagsBits.ManageGuild] });
    expect(actorOf({ guildId: GUILD, member: admin, user: { id: OTHER } })).toEqual({
      id: OTHER,
      isAdmin: true,
    });
    expect(actorOf({ guildId: GUILD, member: apiMember(), user: { id: CREATOR } })).toEqual({
      id: CREATOR,
      isAdmin: false,
    });
  });

  it('sunucu dışında reddeder', () => {
    expect(() => actorOf({ guildId: null, member: null, user: { id: OTHER } })).toThrow(UserError);
  });
});

describe('require* yardımcıları', () => {
  const admin = guildMember({ perms: [PermissionFlagsBits.ManageGuild] });
  const player = guildMember();

  it('requireGuild: DM veya üyesiz etkileşimi reddeder', () => {
    expect(() => requireGuild({ guildId: null, member: null })).toThrow(UserError);
    expect(() => requireGuild({ guildId: GUILD, member: null })).toThrow(UserError);
    expect(() => requireGuild({ guildId: GUILD, member: player })).not.toThrow();
  });

  it('requireGuildAdmin: ManageGuild gerekir', () => {
    expect(() => requireGuildAdmin({ guildId: GUILD, member: admin })).not.toThrow();
    expect(() => requireGuildAdmin({ guildId: GUILD, member: player })).toThrow(/Sunucuyu Yönet/);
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
