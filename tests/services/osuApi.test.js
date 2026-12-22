import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/lib/logger.js';
import {
  OsuApiError,
  PROFILE_CACHE_TTL_MS,
  TOKEN_REFRESH_MARGIN_MS,
  createOsuApi,
  parseUserInput,
  toProfile,
} from '../../src/services/osuApi.js';

const SECRET = 'cok-gizli-osu-anahtari';
const ACCESS_TOKEN = 'gizli-erisim-tokeni';

/** osu! API'nin /users/{user}/osu yanıtından gerekli kısım. */
const USER_BODY = {
  id: 7562902,
  username: 'mrekk',
  country_code: 'AU',
  avatar_url: 'https://a.ppy.sh/7562902',
  location: 'LUMIA-7K2QX9',
  interests: '',
  statistics: { global_rank: 1, pp: 30123.45 },
};

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
const tokenResponse = (expiresIn = 86400) =>
  json(200, { token_type: 'Bearer', expires_in: expiresIn, access_token: ACCESS_TOKEN });

/** Günlük satırlarını yakalayan logger. */
function captureLogger() {
  const lines = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { logger: createLogger(stream), logs: () => lines.join('') };
}

/**
 * Sahte osu! sunucusu: token isteğine token, kullanıcı isteklerine sıradaki yanıtı verir.
 * @param {...(Response | Error | (() => Response))} userResponses
 */
function setup(...userResponses) {
  let clock = 1_000_000;
  const { logger, logs } = captureLogger();
  const queue = [...userResponses];
  const fetch = vi.fn(async (url) => {
    if (url.endsWith('/oauth/token')) return tokenResponse();
    const next = queue.shift() ?? json(200, USER_BODY);
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next() : next;
  });
  const api = createOsuApi({
    clientId: '12345',
    clientSecret: SECRET,
    fetch,
    now: () => clock,
    logger,
  });
  const calls = (part) => fetch.mock.calls.filter(([url]) => url.includes(part));
  return {
    api,
    fetch,
    calls,
    logs,
    advance: (ms) => {
      clock += ms;
    },
  };
}

async function captureError(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Hata bekleniyordu ama fırlatılmadı');
}

describe('parseUserInput', () => {
  it('yalnızca rakamı ID, diğerlerini kullanıcı adı sayar', () => {
    expect(parseUserInput(' 7562902 ')).toEqual({ kind: 'id', value: '7562902' });
    expect(parseUserInput('-[ Cookiezi ]_')).toEqual({ kind: 'username', value: '-[ Cookiezi ]_' });
  });

  it('uzunluğu veya karakterleri hatalı girdiyi reddeder', () => {
    for (const bad of ['a', 'x'.repeat(33), 'ad/../etc', 'çağrı', '@everyone', '', null]) {
      expect(parseUserInput(bad)).toBeNull();
    }
  });
});

describe('toProfile', () => {
  it('API yanıtını Lumia profil biçimine çevirir', () => {
    expect(toProfile(USER_BODY)).toEqual({
      osuUserId: 7562902,
      username: 'mrekk',
      countryCode: 'AU',
      rank: 1,
      pp: 30123.45,
      avatarUrl: 'https://a.ppy.sh/7562902',
      location: 'LUMIA-7K2QX9',
      interests: null,
    });
  });

  it('inaktif oyuncunun rankı null olur', () => {
    const profile = toProfile({ ...USER_BODY, statistics: { global_rank: null, pp: 0 } });
    expect(profile.rank).toBeNull();
    expect(profile.pp).toBe(0);
  });

  it('beklenmeyen yanıtta unavailable hatası verir', () => {
    expect(() => toProfile({ error: 'x' })).toThrow(OsuApiError);
  });
});

describe('createOsuApi — token', () => {
  it('client credentials ile token alır, gizli anahtarı yalnızca gövdede gönderir', async () => {
    const { api, calls } = setup();
    await api.getUser('mrekk');

    const [[url, init]] = calls('/oauth/token');
    expect(url).toBe('https://osu.ppy.sh/oauth/token');
    expect(init.method).toBe('POST');
    expect(Object.fromEntries(init.body)).toEqual({
      client_id: '12345',
      client_secret: SECRET,
      grant_type: 'client_credentials',
      scope: 'public',
    });

    const [[userUrl, userInit]] = calls('/api/v2/');
    expect(userUrl).toBe('https://osu.ppy.sh/api/v2/users/@mrekk/osu');
    expect(userInit.headers.Authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
  });

  it('token süresi dolana kadar yeniden token almaz', async () => {
    const { api, calls, advance } = setup();
    await api.getUser('1', { fresh: true });
    advance(86400_000 - TOKEN_REFRESH_MARGIN_MS - 1);
    await api.getUser('1', { fresh: true });
    expect(calls('/oauth/token')).toHaveLength(1);

    advance(2); // artık yenileme payının içinde
    await api.getUser('1', { fresh: true });
    expect(calls('/oauth/token')).toHaveLength(2);
  });

  it('aynı anda gelen istekler tek token isteğini paylaşır', async () => {
    const { api, calls } = setup();
    await Promise.all([api.getUser('1'), api.getUser('2'), api.getUser('3')]);
    expect(calls('/oauth/token')).toHaveLength(1);
  });

  it('geçersiz istemci bilgisinde auth hatası verir, gizli değeri sızdırmaz', async () => {
    const fetch = vi.fn(async () => json(401, { error: 'invalid_client' }));
    const { logger, logs } = captureLogger();
    const api = createOsuApi({ clientId: '1', clientSecret: SECRET, fetch, logger });

    const error = await captureError(api.getUser('mrekk'));
    expect(error.kind).toBe('auth');
    expect(error.message).not.toContain(SECRET);
    expect(logs()).not.toContain(SECRET);
  });

  it('API 401 dönerse token yenilenip istek bir kez tekrarlanır', async () => {
    const { api, calls } = setup(json(401, {}), json(200, USER_BODY));
    const profile = await api.getUser('mrekk');
    expect(profile.username).toBe('mrekk');
    expect(calls('/oauth/token')).toHaveLength(2);
    expect(calls('/api/v2/')).toHaveLength(2);
  });

  it('ikinci 401 de gelirse auth hatası verir, döngüye girmez', async () => {
    const { api, calls } = setup(json(401, {}), json(401, {}));
    expect((await captureError(api.getUser('mrekk'))).kind).toBe('auth');
    expect(calls('/api/v2/')).toHaveLength(2);
  });
});

describe('createOsuApi — getUser', () => {
  it('sayısal girdiyi ID olarak, adı @ önekiyle ve kodlanmış olarak ister', async () => {
    const { api, calls } = setup();
    await api.getUser('7562902');
    await api.getUser('[ Cookiezi ]', { fresh: true });
    expect(calls('/api/v2/').map(([url]) => url)).toEqual([
      'https://osu.ppy.sh/api/v2/users/7562902/osu',
      'https://osu.ppy.sh/api/v2/users/@%5B%20Cookiezi%20%5D/osu',
    ]);
  });

  it('geçersiz girdide API çağırmadan TypeError fırlatır', async () => {
    const { api, fetch } = setup();
    await expect(api.getUser('../oauth/token')).rejects.toThrow(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('404 → not_found', async () => {
    const { api } = setup(json(404, { error: null }));
    const error = await captureError(api.getUser('yokboyle'));
    expect(error).toBeInstanceOf(OsuApiError);
    expect(error.kind).toBe('not_found');
  });

  it('5xx → unavailable', async () => {
    const { api } = setup(json(503, {}));
    expect((await captureError(api.getUser('mrekk'))).kind).toBe('unavailable');
  });

  it('ağ hatası ve zaman aşımı → unavailable', async () => {
    const timeout = new DOMException('Zaman aşımı', 'TimeoutError');
    const { api } = setup(new TypeError('fetch failed'), timeout);
    expect((await captureError(api.getUser('mrekk'))).kind).toBe('unavailable');
    const error = await captureError(api.getUser('mrekk'));
    expect(error.kind).toBe('unavailable');
    expect(error.message).toContain('zaman aşımı');
  });

  it('her isteğe zaman aşımı sinyali ekler', async () => {
    const { api, fetch } = setup();
    await api.getUser('mrekk');
    for (const [, init] of fetch.mock.calls) {
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('bozuk JSON → unavailable', async () => {
    const { api } = setup(() => new Response('<html>', { status: 200 }));
    expect((await captureError(api.getUser('mrekk'))).kind).toBe('unavailable');
  });

  it('429 → rate_limited; Retry-After dolana kadar API hiç çağrılmaz', async () => {
    const { api, calls, advance } = setup(json(429, {}, { 'Retry-After': '30' }));
    const first = await captureError(api.getUser('mrekk'));
    expect(first.kind).toBe('rate_limited');
    expect(first.retryAfterSeconds).toBe(30);

    advance(10_000);
    const second = await captureError(api.getUser('baska', { fresh: true }));
    expect(second.kind).toBe('rate_limited');
    expect(second.retryAfterSeconds).toBe(20);
    expect(calls('/api/v2/')).toHaveLength(1);

    advance(20_000);
    await expect(api.getUser('mrekk')).resolves.toMatchObject({ username: 'mrekk' });
    expect(calls('/api/v2/')).toHaveLength(2);
  });

  it('token ve gizli anahtar hiçbir günlük satırına yazılmaz', async () => {
    const { api, logs } = setup(json(429, {}), json(503, {}));
    await captureError(api.getUser('mrekk'));
    expect(logs()).not.toContain(SECRET);
    expect(logs()).not.toContain(ACCESS_TOKEN);
  });
});

describe('createOsuApi — profil önbelleği', () => {
  it('5 dk içinde aynı profil için API çağrılmaz (ad büyük/küçük harf ve ID ile)', async () => {
    const { api, calls, advance } = setup();
    await api.getUser('mrekk');
    advance(PROFILE_CACHE_TTL_MS - 1);
    await api.getUser('MREKK');
    await api.getUser('7562902');
    expect(calls('/api/v2/')).toHaveLength(1);
  });

  it('5 dk dolunca yeniden ister', async () => {
    const { api, calls, advance } = setup();
    await api.getUser('mrekk');
    advance(PROFILE_CACHE_TTL_MS);
    await api.getUser('mrekk');
    expect(calls('/api/v2/')).toHaveLength(2);
  });

  it('fresh: true önbelleği atlar ve yeni yanıtla günceller', async () => {
    const updated = { ...USER_BODY, location: 'yeni konum' };
    const { api, calls } = setup(json(200, USER_BODY), json(200, updated));
    await api.getUser('mrekk');
    expect((await api.getUser('mrekk', { fresh: true })).location).toBe('yeni konum');
    expect((await api.getUser('mrekk')).location).toBe('yeni konum');
    expect(calls('/api/v2/')).toHaveLength(2);
  });

  it('hatalı yanıtları önbelleğe almaz', async () => {
    const { api, calls } = setup(json(404, {}), json(200, USER_BODY));
    await captureError(api.getUser('mrekk'));
    await api.getUser('mrekk');
    expect(calls('/api/v2/')).toHaveLength(2);
  });
});

describe('createOsuApi — kurulum', () => {
  it('istemci bilgisi eksikse hemen hata verir', () => {
    expect(() => createOsuApi({ clientId: '', clientSecret: 'x' })).toThrow();
  });
});

describe('getBeatmaps (Faz 8, havuz doğrulama)', () => {
  const beatmap = (id, mode = 'osu') => ({
    id,
    mode,
    version: 'Insane',
    difficulty_rating: 5.37,
    beatmapset: { artist: 'xi', title: 'Blue Zenith' },
  });

  it('tek istekte toplu sorgu; bulunanlar Map olarak döner', async () => {
    const { api, calls } = setup(json(200, { beatmaps: [beatmap(1), beatmap(2, 'mania')] }));
    const found = await api.getBeatmaps([1, 2, 3, 1]);
    expect(calls('/beatmaps')).toHaveLength(1);
    expect(calls('/beatmaps')[0][0]).toContain('/api/v2/beatmaps?ids[]=1&ids[]=2&ids[]=3');
    expect([...found.keys()]).toEqual([1, 2]);
    expect(found.get(1)).toEqual({
      beatmapId: 1,
      mode: 'osu',
      artist: 'xi',
      title: 'Blue Zenith',
      version: 'Insane',
      stars: 5.37,
    });
    expect(found.get(2).mode).toBe('mania');
  });

  it('geçersiz ID listesi TypeError; 429 ve beklenmeyen yanıt OsuApiError', async () => {
    const { api } = setup(json(429, {}, { 'Retry-After': '30' }));
    await expect(api.getBeatmaps([])).rejects.toBeInstanceOf(TypeError);
    await expect(api.getBeatmaps([0])).rejects.toBeInstanceOf(TypeError);
    await expect(
      api.getBeatmaps(Array.from({ length: 51 }, (_, i) => i + 1)),
    ).rejects.toBeInstanceOf(TypeError);
    const limited = await captureError(api.getBeatmaps([1]));
    expect(limited).toMatchObject({ kind: 'rate_limited', retryAfterSeconds: 30 });

    const other = setup(json(200, { nope: true }));
    expect(await captureError(other.api.getBeatmaps([1]))).toMatchObject({ kind: 'unavailable' });
  });
});
