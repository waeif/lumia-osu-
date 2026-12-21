import { describe, expect, it } from 'vitest';
import { ConfigError, enabledFeatures, loadConfig } from '../src/config.js';

const VALID = {
  DISCORD_TOKEN: 'sahte-token-degeri',
  DISCORD_CLIENT_ID: '123456789012345678',
  DISCORD_GUILD_ID: '987654321098765432',
  OSU_CLIENT_ID: '12345',
  OSU_CLIENT_SECRET: 'sahte-osu-gizli-anahtar',
};

describe('loadConfig', () => {
  it('geçerli değerlerle yapılandırmayı döndürür', () => {
    const config = loadConfig(VALID);
    expect(config.discordToken).toBe('sahte-token-degeri');
    expect(config.discordClientId).toBe('123456789012345678');
    expect(config.discordGuildId).toBe('987654321098765432');
    expect(config.databasePath).toBe('./data/lumia.db');
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('turnuva komutları varsayılan olarak kapalıdır', () => {
    const config = loadConfig(VALID);
    expect(config.tournamentsEnabled).toBe(false);
    expect(enabledFeatures(config)).toEqual([]);
    expect(loadConfig({ ...VALID, TOURNAMENTS_ENABLED: ' ' }).tournamentsEnabled).toBe(false);
  });

  it('TOURNAMENTS_ENABLED=true turnuva özelliğini açar', () => {
    const config = loadConfig({ ...VALID, TOURNAMENTS_ENABLED: 'TRUE' });
    expect(config.tournamentsEnabled).toBe(true);
    expect(enabledFeatures(config)).toEqual(['turnuva']);
  });

  it('TOURNAMENTS_ENABLED için true/false dışındaki değeri reddeder', () => {
    const error = captureError(() => loadConfig({ ...VALID, TOURNAMENTS_ENABLED: 'evet' }));
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.problems).toEqual([expect.stringContaining('TOURNAMENTS_ENABLED')]);
  });

  it('boş bırakılan isteğe bağlı değerleri null yapar', () => {
    const config = loadConfig({ ...VALID, DISCORD_GUILD_ID: '   ' });
    expect(config.discordGuildId).toBeNull();
  });

  it('eksik değişkenlerin hepsini tek hatada listeler', () => {
    const error = captureError(() => loadConfig({ DISCORD_TOKEN: '', DISCORD_CLIENT_ID: '' }));
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.problems).toHaveLength(4);
    for (const name of [
      'DISCORD_TOKEN',
      'DISCORD_CLIENT_ID',
      'OSU_CLIENT_ID',
      'OSU_CLIENT_SECRET',
    ]) {
      expect(error.message).toContain(name);
    }
  });

  it('osu! değerlerini döndürür, rakam olmayan OSU_CLIENT_ID değerini reddeder', () => {
    const config = loadConfig(VALID);
    expect(config.osuClientId).toBe('12345');
    expect(config.osuClientSecret).toBe('sahte-osu-gizli-anahtar');

    const error = captureError(() => loadConfig({ ...VALID, OSU_CLIENT_ID: 'abc' }));
    expect(error.problems).toEqual(['OSU_CLIENT_ID yalnızca rakamlardan oluşmalı.']);
  });

  it('rakam olmayan kimlikleri reddeder', () => {
    const error = captureError(() =>
      loadConfig({ ...VALID, DISCORD_CLIENT_ID: 'abc', DISCORD_GUILD_ID: '12' }),
    );
    expect(error.problems).toHaveLength(2);
  });

  it('hata mesajına gizli değeri yazmaz', () => {
    const error = captureError(() =>
      loadConfig({
        DISCORD_TOKEN: 'cok-gizli-token',
        DISCORD_CLIENT_ID: 'hatali',
        OSU_CLIENT_SECRET: 'cok-gizli-osu',
      }),
    );
    expect(error.message).not.toContain('cok-gizli-token');
    expect(error.message).not.toContain('cok-gizli-osu');
  });
});

function captureError(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Hata bekleniyordu ama fırlatılmadı');
}
