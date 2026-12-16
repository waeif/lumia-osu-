import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, GUILD_A, GUILD_B } from '../../helpers/db.js';

const ADMIN = '100000000000000001';
const ROLE = '300000000000000001';
const CHANNEL = '400000000000000001';
const T1 = '2026-12-16T12:00:00.000Z';
const T2 = '2026-12-16T13:00:00.000Z';

let t, settings;
beforeEach(() => {
  t = createTestDb();
  settings = t.repos.guildSettings;
});
afterEach(() => t.close());

describe('guildSettingsRepository', () => {
  it('ayar yapılmamış sunucu için undefined döndürür', () => {
    expect(settings.get(GUILD_A)).toBeUndefined();
  });

  it('organizatör rolünü ve kayıt kanalını ayrı ayrı saklar, birbirinin üzerine yazmaz', () => {
    settings.setOrganizerRole(GUILD_A, ROLE, ADMIN, T1);
    settings.setRegistrationChannel(GUILD_A, CHANNEL, ADMIN, T2);

    expect(settings.get(GUILD_A)).toEqual({
      guildId: GUILD_A,
      organizerRoleId: ROLE,
      registrationChannelId: CHANNEL,
      updatedBy: ADMIN,
      updatedAt: T2,
    });
  });

  it('rol null yapılarak kaldırılabilir', () => {
    settings.setOrganizerRole(GUILD_A, ROLE, ADMIN, T1);
    settings.setOrganizerRole(GUILD_A, null, ADMIN, T2);
    expect(settings.get(GUILD_A).organizerRoleId).toBeNull();
  });

  it('bir sunucunun ayarı başka sunucuyu etkilemez', () => {
    settings.setOrganizerRole(GUILD_A, ROLE, ADMIN, T1);
    expect(settings.get(GUILD_B)).toBeUndefined();
  });
});
