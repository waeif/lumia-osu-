import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

const VALID = {
  DISCORD_TOKEN: 'sahte-token-degeri',
  DISCORD_CLIENT_ID: '123456789012345678',
  DISCORD_GUILD_ID: '987654321098765432',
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

  it('boş bırakılan isteğe bağlı değerleri null yapar', () => {
    const config = loadConfig({ ...VALID, DISCORD_GUILD_ID: '', OSU_CLIENT_ID: '   ' });
    expect(config.discordGuildId).toBeNull();
    expect(config.osuClientId).toBeNull();
  });

  it('eksik değişkenlerin hepsini tek hatada listeler', () => {
    const error = captureError(() => loadConfig({ DISCORD_TOKEN: '', DISCORD_CLIENT_ID: '' }));
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.problems).toHaveLength(2);
    expect(error.message).toContain('DISCORD_TOKEN');
    expect(error.message).toContain('DISCORD_CLIENT_ID');
  });

  it('rakam olmayan kimlikleri reddeder', () => {
    const error = captureError(() =>
      loadConfig({ ...VALID, DISCORD_CLIENT_ID: 'abc', DISCORD_GUILD_ID: '12' }),
    );
    expect(error.problems).toHaveLength(2);
  });

  it('hata mesajına gizli değeri yazmaz', () => {
    const error = captureError(() =>
      loadConfig({ DISCORD_TOKEN: 'cok-gizli-token', DISCORD_CLIENT_ID: 'hatali' }),
    );
    expect(error.message).not.toContain('cok-gizli-token');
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
