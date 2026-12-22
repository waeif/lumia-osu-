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

describe('loadConfig — osu! IRC (Faz 8)', () => {
  const IRC = { OSU_IRC_USERNAME: 'Lumia Bot', OSU_IRC_PASSWORD: 'sahte-irc-sifresi-123' };

  it('ikisi de boşsa lobi kapalı (osuIrc null), bot açılır', () => {
    expect(loadConfig(VALID).osuIrc).toBeNull();
    expect(loadConfig({ ...VALID, OSU_IRC_USERNAME: ' ', OSU_IRC_PASSWORD: '' }).osuIrc).toBeNull();
  });

  it('ikisi de doluysa açık; eşzamanlı lobi varsayılanı 4', () => {
    expect(loadConfig({ ...VALID, ...IRC }).osuIrc).toEqual({
      username: 'Lumia Bot',
      password: 'sahte-irc-sifresi-123',
      maxLobbies: 4,
    });
    expect(loadConfig({ ...VALID, ...IRC, OSU_IRC_MAX_LOBBIES: '2' }).osuIrc.maxLobbies).toBe(2);
  });

  it('yalnızca biri doluysa açılışta hata; şifre mesaja yazılmaz', () => {
    expect(() => loadConfig({ ...VALID, OSU_IRC_USERNAME: 'Lumia' })).toThrow(
      /OSU_IRC_PASSWORD eksik/,
    );
    try {
      loadConfig({ ...VALID, OSU_IRC_PASSWORD: IRC.OSU_IRC_PASSWORD });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect(error.message).toContain('OSU_IRC_USERNAME eksik');
      expect(error.message).not.toContain(IRC.OSU_IRC_PASSWORD);
    }
  });

  it('OSU_IRC_MAX_LOBBIES 1–20 dışını ve geçersiz kullanıcı adını reddeder', () => {
    for (const value of ['0', '21', 'dört', '-1', '2.5']) {
      expect(() => loadConfig({ ...VALID, ...IRC, OSU_IRC_MAX_LOBBIES: value })).toThrow(
        /OSU_IRC_MAX_LOBBIES/,
      );
    }
    expect(() => loadConfig({ ...VALID, ...IRC, OSU_IRC_USERNAME: 'a\r\nQUIT' })).toThrow(
      /OSU_IRC_USERNAME geçerli/,
    );
  });
});
