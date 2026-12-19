import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import {
  createSettingsService,
  validateOrganizerRole,
} from '../../src/services/settingsService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';

const ADMIN = '300000000000000001';
const ROLE_1 = '500000000000000001';
const ROLE_2 = '500000000000000002';

let t, service;
beforeEach(() => {
  t = createTestDb();
  service = createSettingsService({ repos: t.repos });
});
afterEach(() => t.close());

const auditRows = () =>
  t.db
    .prepare('SELECT guild_id, actor_discord_id, action, target_type, details FROM audit_log')
    .all();

describe('validateOrganizerRole', () => {
  it('@everyone rolünü reddeder (kimliği sunucu kimliğidir)', () => {
    expect(() => validateOrganizerRole({ id: GUILD_A, managed: false }, GUILD_A)).toThrow(
      /@everyone/,
    );
  });

  it('bot/entegrasyon rolünü reddeder', () => {
    expect(() => validateOrganizerRole({ id: ROLE_1, managed: true }, GUILD_A)).toThrow(UserError);
  });

  it('normal rolü kabul eder', () => {
    expect(() => validateOrganizerRole({ id: ROLE_1, managed: false }, GUILD_A)).not.toThrow();
  });
});

describe('setOrganizerRole', () => {
  it('rolü kaydeder ve denetim kaydı yazar', () => {
    const result = service.setOrganizerRole({
      guildId: GUILD_A,
      actorId: ADMIN,
      role: { id: ROLE_1, managed: false },
    });

    expect(result).toEqual({ roleId: ROLE_1, previousRoleId: null });
    expect(t.repos.guildSettings.get(GUILD_A)).toMatchObject({
      organizerRoleId: ROLE_1,
      updatedBy: ADMIN,
    });
    expect(auditRows()).toEqual([
      {
        guild_id: GUILD_A,
        actor_discord_id: ADMIN,
        action: 'ayar_organizator_rolu',
        target_type: 'guild_settings',
        details: JSON.stringify({ roleId: ROLE_1, previousRoleId: null }),
      },
    ]);
  });

  it('rol değişince önceki rolü döndürür ve kaydeder', () => {
    service.setOrganizerRole({ guildId: GUILD_A, actorId: ADMIN, role: { id: ROLE_1 } });
    const result = service.setOrganizerRole({
      guildId: GUILD_A,
      actorId: ADMIN,
      role: { id: ROLE_2, managed: false },
    });

    expect(result).toEqual({ roleId: ROLE_2, previousRoleId: ROLE_1 });
    expect(t.repos.guildSettings.get(GUILD_A).organizerRoleId).toBe(ROLE_2);
    expect(JSON.parse(auditRows().at(-1).details)).toEqual({
      roleId: ROLE_2,
      previousRoleId: ROLE_1,
    });
  });

  it('geçersiz rolde hiçbir şey yazılmaz', () => {
    expect(() =>
      service.setOrganizerRole({
        guildId: GUILD_A,
        actorId: ADMIN,
        role: { id: GUILD_A, managed: false },
      }),
    ).toThrow(UserError);
    expect(t.repos.guildSettings.get(GUILD_A)).toBeUndefined();
    expect(auditRows()).toEqual([]);
  });

  it('bir sunucunun ayarı başka sunucuyu etkilemez', () => {
    service.setOrganizerRole({ guildId: GUILD_A, actorId: ADMIN, role: { id: ROLE_1 } });
    expect(t.repos.guildSettings.get(GUILD_B)).toBeUndefined();
  });
});
