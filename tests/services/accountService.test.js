import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import {
  MAX_VERIFY_ATTEMPTS,
  VERIFY_CODE_ALPHABET,
  VERIFY_COOLDOWN_MS,
  VERIFY_TTL_MS,
  createAccountService,
  generateVerifyCode,
  profileHasCode,
} from '../../src/services/accountService.js';
import { OsuApiError } from '../../src/services/osuApi.js';
import { createTestDb } from '../helpers/db.js';

const ME = '300000000000000001';
const OTHER = '300000000000000002';
/** randomInt her zaman 0 → kod "LUMIA-222222". */
const CODE = 'LUMIA-222222';

const profile = (overrides = {}) => ({
  osuUserId: 7562902,
  username: 'mrekk',
  countryCode: 'AU',
  rank: 1,
  pp: 30000,
  avatarUrl: 'https://a.ppy.sh/7562902',
  location: null,
  interests: null,
  ...overrides,
});

let t, clock, osuApi, service;
beforeEach(() => {
  t = createTestDb();
  clock = Date.parse('2026-12-16T10:00:00.000Z');
  osuApi = { getUser: vi.fn(async () => profile()) };
  service = createAccountService({
    repos: t.repos,
    osuApi,
    now: () => clock,
    randomInt: () => 0,
  });
});
afterEach(() => t.close());

async function captureError(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Hata bekleniyordu ama fırlatılmadı');
}

/** Kodu al, sonra osu! profilinde Konum alanında kod varmış gibi yap. */
async function startAndWriteCode(discordId = ME, location = CODE) {
  await service.startLink({ discordId, userInput: 'mrekk' });
  osuApi.getUser.mockResolvedValue(profile({ location }));
}

describe('generateVerifyCode', () => {
  it('LUMIA- + 6 karakter, karışan karakter içermez', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateVerifyCode()).toMatch(/^LUMIA-[2-9A-HJKMNP-Z]{6}$/);
    }
    expect(VERIFY_CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });

  it('rastgele kaynağı alfabenin uzunluğuyla çağırır', () => {
    const randomInt = vi.fn(() => VERIFY_CODE_ALPHABET.length - 1);
    expect(generateVerifyCode(randomInt)).toBe('LUMIA-ZZZZZZ');
    expect(randomInt).toHaveBeenCalledWith(VERIFY_CODE_ALPHABET.length);
  });
});

describe('profileHasCode', () => {
  it('büyük/küçük harf ve boşluk duyarsız arar, Konum yoksa İlgi alanlarına bakar', () => {
    expect(profileHasCode({ location: '  lumia-222222 ', interests: null }, CODE)).toBe(true);
    expect(profileHasCode({ location: 'İstanbul LUMIA-222222', interests: null }, CODE)).toBe(true);
    expect(profileHasCode({ location: null, interests: 'LUMIA-222222' }, CODE)).toBe(true);
  });

  it('kod yoksa veya eksikse false', () => {
    expect(profileHasCode({ location: 'LUMIA-22222', interests: null }, CODE)).toBe(false);
    expect(profileHasCode({ location: null, interests: null }, CODE)).toBe(false);
  });
});

describe('startLink', () => {
  it('kod üretir, 10 dk geçerli olarak kaydeder', async () => {
    const result = await service.startLink({ discordId: ME, userInput: ' mrekk ' });
    expect(result.code).toBe(CODE);
    expect(result.expiresAt.getTime()).toBe(clock + VERIFY_TTL_MS);
    expect(osuApi.getUser).toHaveBeenCalledWith('mrekk');

    const player = t.repos.players.findByDiscordId(ME);
    expect(player).toMatchObject({ verifyCode: CODE, verifyOsuUserId: 7562902, verifyAttempts: 0 });
  });

  it('geçersiz kullanıcı adında osu! API çağrılmadan parametre adını söyler', async () => {
    const error = await captureError(service.startLink({ discordId: ME, userInput: 'a' }));
    expect(error).toBeInstanceOf(UserError);
    expect(error.what).toContain('osu_kullanici');
    expect(osuApi.getUser).not.toHaveBeenCalled();
  });

  it('var olmayan kullanıcıda anlaşılır uyarı verir', async () => {
    osuApi.getUser.mockRejectedValue(new OsuApiError('not_found', 'x'));
    const error = await captureError(service.startLink({ discordId: ME, userInput: 'yokboyle' }));
    expect(error).toBeInstanceOf(UserError);
    expect(error.what).toContain('yokboyle');
  });

  it('osu! kapalıysa "birazdan dene" der', async () => {
    osuApi.getUser.mockRejectedValue(new OsuApiError('unavailable', 'x'));
    const error = await captureError(service.startLink({ discordId: ME, userInput: 'mrekk' }));
    expect(error.what).toBe('osu! şu an yanıt vermiyor.');
  });

  it('osu! hesabı başka Discord hesabına bağlıysa kod hiç üretmez', async () => {
    await startAndWriteCode(OTHER);
    await service.verifyLink({ discordId: OTHER });

    osuApi.getUser.mockResolvedValue(profile());
    const error = await captureError(service.startLink({ discordId: ME, userInput: 'mrekk' }));
    expect(error.what).toContain('başka bir Discord hesabına bağlı');
    expect(t.repos.players.findByDiscordId(ME).verifyCode).toBeNull();
  });

  it('kendi hesabı zaten bağlıysa kaldırmasını söyler', async () => {
    await startAndWriteCode();
    await service.verifyLink({ discordId: ME });
    const error = await captureError(service.startLink({ discordId: ME, userInput: 'mrekk' }));
    expect(error.next).toContain('/hesap kaldir');
  });

  it('yeni kod eski kodu geçersiz kılar ve deneme sayısını sıfırlar', async () => {
    let n = 0;
    service = createAccountService({
      repos: t.repos,
      osuApi,
      now: () => clock,
      randomInt: () => n++ % VERIFY_CODE_ALPHABET.length,
    });
    const first = await service.startLink({ discordId: ME, userInput: 'mrekk' });
    await captureError(service.verifyLink({ discordId: ME }));
    const second = await service.startLink({ discordId: ME, userInput: 'mrekk' });

    expect(second.code).not.toBe(first.code);
    expect(t.repos.players.findByDiscordId(ME)).toMatchObject({
      verifyCode: second.code,
      verifyAttempts: 0,
    });
  });
});

describe('verifyLink', () => {
  it('kod profildeyse hesabı bağlar; profil önbelleksiz okunur', async () => {
    await startAndWriteCode();
    const { profile: linked } = await service.verifyLink({ discordId: ME });

    expect(linked.username).toBe('mrekk');
    expect(osuApi.getUser).toHaveBeenLastCalledWith('7562902', { fresh: true });
    expect(t.repos.players.findByDiscordId(ME)).toMatchObject({
      osuUserId: 7562902,
      verifyCode: null,
    });
  });

  it('bekleyen kod yoksa önce /hesap bagla demesini söyler', async () => {
    const error = await captureError(service.verifyLink({ discordId: ME }));
    expect(error.next).toContain('/hesap bagla');
    expect(osuApi.getUser).not.toHaveBeenCalled();
  });

  it('kod başka bir kullanıcı tarafından doğrulanamaz', async () => {
    await startAndWriteCode(ME);
    const error = await captureError(service.verifyLink({ discordId: OTHER }));
    expect(error.what).toContain('Bekleyen bir doğrulama kodun yok');
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBeNull();
  });

  it('başkasının profiline kod yazılmadan bağlanamaz; kalan hakkı söyler', async () => {
    await startAndWriteCode(ME, 'Berlin');
    const error = await captureError(service.verifyLink({ discordId: ME }));
    expect(error.what).toContain('bulunamadı');
    expect(error.next).toContain(`kalan hak: ${MAX_VERIFY_ATTEMPTS - 1}`);
    expect(t.repos.players.findByDiscordId(ME)).toMatchObject({
      osuUserId: null,
      verifyAttempts: 1,
    });
  });

  it('süresi dolan kodu siler ve yeni kod almasını söyler', async () => {
    await startAndWriteCode();
    clock += VERIFY_TTL_MS;
    const error = await captureError(service.verifyLink({ discordId: ME }));
    expect(error.what).toContain('süresi doldu');
    expect(error.next).toContain('/hesap bagla');
    expect(t.repos.players.findByDiscordId(ME).verifyCode).toBeNull();
  });

  it('denemeler arasında 10 sn bekletir, API çağırmaz', async () => {
    await startAndWriteCode(ME, 'yok');
    await captureError(service.verifyLink({ discordId: ME }));
    const calls = osuApi.getUser.mock.calls.length;

    clock += 4_000;
    const error = await captureError(service.verifyLink({ discordId: ME }));
    expect(error.next).toContain('6 saniye');
    expect(osuApi.getUser.mock.calls.length).toBe(calls);

    clock += VERIFY_COOLDOWN_MS;
    expect((await captureError(service.verifyLink({ discordId: ME }))).next).toContain('kalan hak');
  });

  it('5 başarısız denemeden sonra kodu iptal eder', async () => {
    await startAndWriteCode(ME, 'yok');
    let error;
    for (let i = 0; i < MAX_VERIFY_ATTEMPTS; i++) {
      error = await captureError(service.verifyLink({ discordId: ME }));
      clock += VERIFY_COOLDOWN_MS;
    }
    expect(error.what).toContain('deneme hakkın bitti');
    expect(t.repos.players.findByDiscordId(ME).verifyCode).toBeNull();
  });

  it('osu! hata verirse deneme hakkı düşmez', async () => {
    await startAndWriteCode();
    osuApi.getUser.mockRejectedValue(
      new OsuApiError('rate_limited', 'x', { retryAfterSeconds: 7 }),
    );
    const error = await captureError(service.verifyLink({ discordId: ME }));
    expect(error.next).toContain('7 saniye');
    expect(t.repos.players.findByDiscordId(ME).verifyAttempts).toBe(0);
  });

  it('beklenmeyen hatayı olduğu gibi iletir (genel hata mesajı için)', async () => {
    await startAndWriteCode();
    osuApi.getUser.mockRejectedValue(new Error('beklenmeyen'));
    const error = await captureError(service.verifyLink({ discordId: ME }));
    expect(error).not.toBeInstanceOf(UserError);
  });

  it('doğrulama sırasında hesap başkasına bağlanmışsa reddeder', async () => {
    await startAndWriteCode(ME);
    await startAndWriteCode(OTHER);
    await service.verifyLink({ discordId: OTHER });

    const error = await captureError(service.verifyLink({ discordId: ME }));
    expect(error.what).toContain('başka bir Discord hesabına bağlı');
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBeNull();
  });
});

describe('prepareUnlink / unlink', () => {
  async function link() {
    await startAndWriteCode();
    await service.verifyLink({ discordId: ME });
  }

  it('bağlı hesabı kaldırır; sonra yeniden bağlanabilir', async () => {
    await link();
    expect(service.prepareUnlink({ discordId: ME })).toEqual({
      osuUsername: 'mrekk',
      unstartedCount: 0,
    });
    expect(service.unlink({ discordId: ME })).toEqual({
      osuUsername: 'mrekk',
      leftTournaments: [],
    });
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBeNull();

    clock += VERIFY_COOLDOWN_MS;
    await link();
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBe(7562902);
  });

  it('başlamamış turnuva kayıtlarını önceden sayar, kaldırınca güncel sayılarla döndürür', async () => {
    await link();
    const player = t.repos.players.findByDiscordId(ME);
    const guildId = '111111111111111111';
    const tournamentId = t.repos.tournaments.create(guildId, {
      name: 'Kupa',
      maxParticipants: 4,
      createdBy: OTHER,
    });
    const other = t.repos.players.getOrCreate(OTHER);
    t.repos.participants.add(guildId, tournamentId, player.id, 1);
    t.repos.participants.add(guildId, tournamentId, other.id, 2);

    expect(service.prepareUnlink({ discordId: ME }).unstartedCount).toBe(1);
    const { leftTournaments } = service.unlink({ discordId: ME });
    expect(leftTournaments).toHaveLength(1);
    expect(leftTournaments[0].tournament).toMatchObject({ id: tournamentId, guildId });
    expect(leftTournaments[0].participantCount).toBe(1);
  });

  it('bağlı hesap yoksa /hesap bagla önerir', () => {
    for (const fn of [service.prepareUnlink, service.unlink]) {
      const error = (() => {
        try {
          fn({ discordId: ME });
        } catch (e) {
          return e;
        }
      })();
      expect(error).toBeInstanceOf(UserError);
      expect(error.next).toContain('/hesap bagla');
    }
  });

  it('devam eden turnuvadaysa hem ön kontrolde hem onayda engeller', async () => {
    await link();
    const player = t.repos.players.findByDiscordId(ME);
    const tournamentId = t.repos.tournaments.create('111111111111111111', {
      name: 'Kupa',
      maxParticipants: 4,
      bestOf: 3,
      createdBy: OTHER,
    });
    t.repos.participants.add('111111111111111111', tournamentId, player.id, 1);
    t.repos.tournaments.transitionStatus(
      '111111111111111111',
      tournamentId,
      'kayit_acik',
      'devam_ediyor',
    );

    expect(() => service.prepareUnlink({ discordId: ME })).toThrow('Devam eden bir turnuvada');
    expect(() => service.unlink({ discordId: ME })).toThrow('Devam eden bir turnuvada');
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBe(7562902);
  });
});
