/**
 * osu! API v2 — projedeki TEK erişim noktası (yerleşik fetch).
 *
 * - Token: client credentials ile alınır, bellekte tutulur, süresi dolmadan yeniden alınmaz.
 *   Aynı anda gelen istekler tek bir token isteğini paylaşır.
 * - Her istekte 5 sn zaman aşımı. 429'da Retry-After süresi boyunca API'ye hiç gidilmez;
 *   döngüsel yeniden deneme yapılmaz.
 * - Profil yanıtları 5 dk önbellekte tutulur (doğrulama için `fresh: true` ile atlanır).
 * - Gizli anahtar ve token hiçbir hata mesajına veya günlüğe yazılmaz.
 */
import { logger as defaultLogger } from '../lib/logger.js';

export const OSU_BASE_URL = 'https://osu.ppy.sh';
export const REQUEST_TIMEOUT_MS = 5_000;
export const PROFILE_CACHE_TTL_MS = 5 * 60_000;
/** Token süresi dolmadan bu kadar önce yenilenir (saat kayması ve istek süresi payı). */
export const TOKEN_REFRESH_MARGIN_MS = 60_000;
/** Önbellek sınırı: bellek kullanımı sınırsız büyümesin. */
export const PROFILE_CACHE_MAX_ENTRIES = 500;
/** Retry-After başlığı yoksa beklenen süre. */
const DEFAULT_RETRY_AFTER_SECONDS = 60;

/** osu! kullanıcı adı: 2–32 karakter; harf, rakam, boşluk, - _ [ ] — veya yalnızca rakam (ID). */
const USERNAME_PATTERN = /^[A-Za-z0-9 _\-[\]]{2,32}$/;
const USER_ID_PATTERN = /^\d{1,10}$/;

/**
 * osu! API hatasının türü:
 * - `not_found`    Kullanıcı yok (404)
 * - `rate_limited` Hız sınırı (429); `retryAfterSeconds` dolu
 * - `unavailable`  osu! yanıt vermiyor (5xx, ağ hatası, zaman aşımı, beklenmeyen yanıt)
 * - `auth`         OSU_CLIENT_ID / OSU_CLIENT_SECRET geçersiz (yapılandırma sorunu)
 * @typedef {'not_found' | 'rate_limited' | 'unavailable' | 'auth'} OsuApiErrorKind
 */

export class OsuApiError extends Error {
  /**
   * @param {OsuApiErrorKind} kind
   * @param {string} message Yalnızca günlük için; kullanıcıya gösterilmez
   * @param {{ status?: number, retryAfterSeconds?: number, cause?: unknown }} [details]
   */
  constructor(kind, message, { status, retryAfterSeconds, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'OsuApiError';
    this.kind = kind;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Doğrulama için ek alanlarla osu! profili.
 * `osuUserId … avatarUrl` alanları playerRepository'deki OsuProfile ile aynıdır.
 * @typedef {import('../db/repositories/playerRepository.js').OsuProfile & {
 *   location: string | null,
 *   interests: string | null,
 * }} OsuUserProfile
 */

/**
 * Kullanıcı girdisini (ad veya ID) doğrular ve önbellek anahtarına çevirir.
 * @param {string} input
 * @returns {{ kind: 'id', value: string } | { kind: 'username', value: string } | null}
 *   Geçersizse null
 */
export function parseUserInput(input) {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (USER_ID_PATTERN.test(value)) return { kind: 'id', value };
  if (USERNAME_PATTERN.test(value)) return { kind: 'username', value };
  return null;
}

/**
 * API yanıtını Lumia'nın profil biçimine çevirir. Beklenen alanlar yoksa hata fırlatır.
 * @param {any} body
 * @returns {OsuUserProfile}
 */
export function toProfile(body) {
  if (!body || !Number.isInteger(body.id) || typeof body.username !== 'string') {
    throw new OsuApiError('unavailable', 'osu! API beklenmeyen kullanıcı yanıtı döndürdü');
  }
  const stats = body.statistics ?? {};
  const text = (v) => (typeof v === 'string' && v.length > 0 ? v : null);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    osuUserId: body.id,
    username: body.username,
    countryCode: text(body.country_code),
    rank: num(stats.global_rank),
    pp: num(stats.pp),
    avatarUrl: text(body.avatar_url),
    location: text(body.location),
    interests: text(body.interests),
  };
}

/** Toplu beatmap uç noktasının bir istekte kabul ettiği en fazla ID. */
export const MAX_BEATMAP_IDS = 50;

/**
 * Havuz için map bilgisi.
 * @typedef {object} OsuBeatmap
 * @property {number} beatmapId
 * @property {'osu' | 'taiko' | 'fruits' | 'mania'} mode
 * @property {string} artist
 * @property {string} title
 * @property {string} version
 * @property {number} stars
 */

/**
 * API'nin beatmap nesnesini Lumia biçimine çevirir; beklenen alanlar yoksa null.
 * @param {any} body
 * @returns {OsuBeatmap | null}
 */
export function toBeatmap(body) {
  if (!body || !Number.isInteger(body.id) || typeof body.mode !== 'string') return null;
  const set = body.beatmapset ?? {};
  const text = (v) => (typeof v === 'string' ? v.slice(0, 200) : '?');
  return {
    beatmapId: body.id,
    mode: body.mode,
    artist: text(set.artist),
    title: text(set.title),
    version: text(body.version),
    stars:
      typeof body.difficulty_rating === 'number' && Number.isFinite(body.difficulty_rating)
        ? Math.max(0, body.difficulty_rating)
        : 0,
  };
}

/**
 * @param {object} options
 * @param {string} options.clientId
 * @param {string} options.clientSecret
 * @param {typeof fetch} [options.fetch] Testlerde sahte fetch verilir
 * @param {() => number} [options.now] Şu anki zaman (ms); testlerde sahte saat
 * @param {import('pino').Logger} [options.logger]
 */
export function createOsuApi({
  clientId,
  clientSecret,
  fetch: fetchFn = globalThis.fetch,
  now = Date.now,
  logger = defaultLogger,
}) {
  if (!clientId || !clientSecret) {
    throw new Error('osu! API için clientId ve clientSecret gerekli.');
  }

  /** @type {{ value: string, expiresAt: number } | null} */
  let token = null;
  /** @type {Promise<string> | null} Devam eden token isteği (eşzamanlı istekler paylaşır) */
  let tokenRequest = null;
  /** 429 sonrası bu zamana kadar API'ye istek gönderilmez (ms). */
  let blockedUntil = 0;
  /** @type {Map<string, { profile: OsuUserProfile, expiresAt: number }>} */
  const profileCache = new Map();

  /**
   * Zaman aşımlı fetch. Ağ hatası ve zaman aşımı `unavailable` olur.
   * @param {string} url
   * @param {RequestInit} init
   */
  async function request(url, init) {
    try {
      return await fetchFn(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new OsuApiError(
        'unavailable',
        timedOut ? 'osu! API zaman aşımı' : 'osu! API ağ hatası',
        { cause: error },
      );
    }
  }

  /** 429 yanıtını işler: bekleme süresini kaydeder ve hata döndürür. */
  function rateLimited(response) {
    const header = Number.parseInt(response.headers.get('retry-after') ?? '', 10);
    const retryAfterSeconds =
      Number.isFinite(header) && header > 0 ? header : DEFAULT_RETRY_AFTER_SECONDS;
    blockedUntil = now() + retryAfterSeconds * 1000;
    logger.warn({ retryAfterSeconds }, 'osu! API hız sınırına ulaşıldı');
    return new OsuApiError('rate_limited', 'osu! API hız sınırı', {
      status: 429,
      retryAfterSeconds,
    });
  }

  function assertNotBlocked() {
    const remaining = blockedUntil - now();
    if (remaining > 0) {
      throw new OsuApiError('rate_limited', 'osu! API hız sınırı (bekleniyor)', {
        status: 429,
        retryAfterSeconds: Math.ceil(remaining / 1000),
      });
    }
  }

  /** Yeni token alır. Gizli anahtar yalnızca istek gövdesinde gider. */
  async function fetchToken() {
    const response = await request(`${OSU_BASE_URL}/oauth/token`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'client_credentials',
        scope: 'public',
      }),
    });

    if (response.status === 429) throw rateLimited(response);
    if (response.status === 400 || response.status === 401) {
      logger.error(
        { status: response.status },
        'osu! token alınamadı: OSU_CLIENT_ID/SECRET geçersiz',
      );
      throw new OsuApiError('auth', 'osu! istemci bilgileri geçersiz', { status: response.status });
    }
    if (!response.ok) {
      throw new OsuApiError('unavailable', 'osu! token isteği başarısız', {
        status: response.status,
      });
    }

    const body = await response.json().catch(() => null);
    if (typeof body?.access_token !== 'string' || !Number.isFinite(body?.expires_in)) {
      throw new OsuApiError('unavailable', 'osu! token yanıtı beklenmeyen biçimde');
    }
    token = { value: body.access_token, expiresAt: now() + body.expires_in * 1000 };
    logger.info({ expiresInSeconds: body.expires_in }, 'osu! API token alındı');
    return token.value;
  }

  /**
   * Geçerli token'ı döndürür; yalnızca yoksa veya süresi dolmak üzereyse yenisini alır.
   * @returns {Promise<string>}
   */
  async function getToken() {
    if (token && token.expiresAt - TOKEN_REFRESH_MARGIN_MS > now()) return token.value;
    tokenRequest ??= fetchToken().finally(() => {
      tokenRequest = null;
    });
    return tokenRequest;
  }

  /**
   * Yetkili GET isteği. 401'de token bir kez yenilenip istek bir kez tekrarlanır.
   * @param {string} path `/api/v2/...`
   */
  async function apiGet(path) {
    assertNotBlocked();
    for (let attempt = 1; ; attempt++) {
      const accessToken = await getToken();
      const response = await request(`${OSU_BASE_URL}${path}`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
      });
      if (response.status === 401 && attempt === 1) {
        token = null; // iptal edilmiş olabilir; bir kez yenisiyle dene
        continue;
      }
      return response;
    }
  }

  /** @param {OsuUserProfile} profile */
  function cacheProfile(profile) {
    const entry = { profile, expiresAt: now() + PROFILE_CACHE_TTL_MS };
    for (const key of [`id:${profile.osuUserId}`, `name:${profile.username.toLowerCase()}`]) {
      profileCache.delete(key); // yeniden ekleyince Map sırasında en sona geçer
      profileCache.set(key, entry);
    }
    while (profileCache.size > PROFILE_CACHE_MAX_ENTRIES) {
      profileCache.delete(profileCache.keys().next().value); // en eski kayıt
    }
  }

  /** @param {string} key */
  function cachedProfile(key) {
    const entry = profileCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now()) {
      profileCache.delete(key);
      return null;
    }
    return entry.profile;
  }

  /**
   * Hata yanıtlarını OsuApiError'a çevirir (200 dışı).
   * @param {Response} response
   */
  function assertOk(response) {
    if (response.status === 429) throw rateLimited(response);
    if (response.status === 401 || response.status === 403) {
      logger.error({ status: response.status }, 'osu! API isteği yetkilendirilemedi');
      throw new OsuApiError('auth', 'osu! API yetkilendirme hatası', { status: response.status });
    }
    if (!response.ok) {
      throw new OsuApiError('unavailable', 'osu! API hata döndürdü', { status: response.status });
    }
  }

  return {
    /**
     * Birden çok beatmap'i **tek istekte** getirir (`GET /beatmaps?ids[]=…`, en fazla 50).
     * Bulunamayan ID'ler sonuçta yer almaz.
     * @param {number[]} ids
     * @returns {Promise<Map<number, OsuBeatmap>>} beatmap ID → bilgi
     * @throws {OsuApiError | TypeError} TypeError: ID listesi geçersiz
     */
    async getBeatmaps(ids) {
      if (
        !Array.isArray(ids) ||
        ids.length === 0 ||
        ids.length > MAX_BEATMAP_IDS ||
        ids.some((id) => !Number.isInteger(id) || id <= 0)
      ) {
        throw new TypeError(`1–${MAX_BEATMAP_IDS} pozitif tam sayı beatmap ID'si gerekli`);
      }
      const query = [...new Set(ids)].map((id) => `ids[]=${id}`).join('&');
      const response = await apiGet(`/api/v2/beatmaps?${query}`);
      assertOk(response);
      const body = await response.json().catch(() => null);
      if (!Array.isArray(body?.beatmaps)) {
        throw new OsuApiError('unavailable', 'osu! API beklenmeyen beatmap yanıtı döndürdü');
      }
      const found = new Map();
      for (const raw of body.beatmaps) {
        const beatmap = toBeatmap(raw);
        if (beatmap) found.set(beatmap.beatmapId, beatmap);
      }
      return found;
    },

    /**
     * osu! (standart mod) profilini getirir: `GET /users/{user}/osu`.
     * @param {string} userInput Kullanıcı adı veya sayısal ID (yalnızca rakam = ID)
     * @param {{ fresh?: boolean }} [options] fresh: önbelleği atla (hesap doğrulamada zorunlu)
     * @returns {Promise<OsuUserProfile>}
     * @throws {OsuApiError | TypeError} TypeError: girdi geçersiz (çağıran önceden doğrulamalı)
     */
    async getUser(userInput, { fresh = false } = {}) {
      const parsed = parseUserInput(userInput);
      if (!parsed) throw new TypeError('Geçersiz osu! kullanıcı adı veya ID');

      const cacheKey =
        parsed.kind === 'id' ? `id:${parsed.value}` : `name:${parsed.value.toLowerCase()}`;
      if (!fresh) {
        const cached = cachedProfile(cacheKey);
        if (cached) return cached;
      }

      // "@" öneki: değerin kullanıcı adı olarak aranmasını sağlar.
      const userSegment =
        parsed.kind === 'id' ? parsed.value : `@${encodeURIComponent(parsed.value)}`;
      const response = await apiGet(`/api/v2/users/${userSegment}/osu`);

      if (response.status === 404) {
        throw new OsuApiError('not_found', 'osu! kullanıcısı bulunamadı', { status: 404 });
      }
      if (response.status === 429) throw rateLimited(response);
      if (response.status === 401 || response.status === 403) {
        logger.error({ status: response.status }, 'osu! API isteği yetkilendirilemedi');
        throw new OsuApiError('auth', 'osu! API yetkilendirme hatası', {
          status: response.status,
        });
      }
      if (!response.ok) {
        throw new OsuApiError('unavailable', 'osu! API hata döndürdü', {
          status: response.status,
        });
      }

      const body = await response.json().catch(() => null);
      const profile = toProfile(body);
      cacheProfile(profile);
      return profile;
    },
  };
}
