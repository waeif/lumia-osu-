import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, GUILD_A, GUILD_B } from '../../helpers/db.js';

const ADMIN = '100000000000000001';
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

  it('kayıt kanalını saklar ve günceller', () => {
    settings.setRegistrationChannel(GUILD_A, CHANNEL, ADMIN, T1);
    expect(settings.get(GUILD_A)).toEqual({
      guildId: GUILD_A,
      registrationChannelId: CHANNEL,
      updatedBy: ADMIN,
      updatedAt: T1,
    });
    settings.setRegistrationChannel(GUILD_A, null, ADMIN, T2);
    expect(settings.get(GUILD_A)).toMatchObject({ registrationChannelId: null, updatedAt: T2 });
  });

  it('bir sunucunun ayarı başka sunucuyu etkilemez', () => {
    settings.setRegistrationChannel(GUILD_A, CHANNEL, ADMIN, T1);
    expect(settings.get(GUILD_B)).toBeUndefined();
  });
});
