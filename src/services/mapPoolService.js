/**
 * Mappool'lar (Faz 8). Saf kurallar (`parseBeatmapIds`, `buildSlots`, `nearestPools`) ve
 * `/havuz` komutunun işi: map ID'leri osu! API'den **tek istekte** doğrulanır (var mı,
 * osu!standard mı), bilgileri havuzla birlikte önbelleğe yazılır.
 */
import { UserError } from '../lib/errors.js';
import { toUserError } from './osuErrors.js';

/** Slot grubu başına en az/en fazla map (TB tek). Veritabanı CHECK'i ile aynı sınırlar. */
export const SLOT_LIMITS = Object.freeze({
  NM: { min: 1, max: 6 },
  HD: { min: 0, max: 4 },
  HR: { min: 0, max: 4 },
  DT: { min: 0, max: 4 },
  FM: { min: 0, max: 4 },
  TB: { min: 0, max: 1 },
});

export const POOL_NAME_MAX = 64;
export const POOL_ELO_MIN = 100;
export const POOL_ELO_MAX = 5000;

/** Tek map: sayı veya osu! bağlantısı (`/b/123`, `/beatmaps/123`, `#osu/123`). */
const ID_TOKEN =
  /^(?:\d{1,10}|https?:\/\/osu\.ppy\.sh\/(?:b|beatmaps)\/(\d{1,10})|https?:\/\/osu\.ppy\.sh\/beatmapsets\/\d{1,10}#osu\/(\d{1,10}))$/;

/**
 * Seçenek metnindeki map ID'lerini çözer: boşluk veya virgülle ayrılmış sayılar/bağlantılar.
 * @param {string | null | undefined} text
 * @param {string} param Hata mesajında görünen seçenek adı (ör. `nm`)
 * @returns {number[]}
 * @throws {UserError} Tanınmayan parça
 */
export function parseBeatmapIds(text, param) {
  const tokens = String(text ?? '')
    .split(/[\s,;]+/)
    .filter(Boolean);
  return tokens.map((token) => {
    const match = ID_TOKEN.exec(token);
    const id = match && Number(match[1] ?? match[2] ?? token);
    if (!id || id <= 0) {
      throw new UserError(
        `\`${param}\` içinde tanınmayan değer var.`,
        'Map ID’lerini boşluk veya virgülle ayırarak yaz (ör. `129891 658127`) ya da osu! bağlantısını yapıştır.',
      );
    }
    return id;
  });
}

/**
 * Seçeneklerden slot listesi üretir: NM1…NMn, HD1…, …, TB.
 * @param {Partial<Record<'nm' | 'hd' | 'hr' | 'dt' | 'fm' | 'tb', string | null>>} form
 * @returns {{ slot: string, beatmapId: number }[]}
 * @throws {UserError} Sayı sınırı, tekrar eden map
 */
export function buildSlots(form) {
  const slots = [];
  for (const [group, { min, max }] of Object.entries(SLOT_LIMITS)) {
    const param = group.toLowerCase();
    const ids = parseBeatmapIds(form[param], param);
    if (ids.length < min || ids.length > max) {
      throw new UserError(
        `\`${param}\` için ${min === max || min === 0 ? `en fazla ${max}` : `${min}–${max}`} map yazmalısın (${ids.length} yazıldı).`,
        'Map ID’lerini boşluk veya virgülle ayır.',
      );
    }
    ids.forEach((beatmapId, index) => {
      slots.push({ slot: group === 'TB' ? 'TB' : `${group}${index + 1}`, beatmapId });
    });
  }
  const seen = new Map();
  for (const { slot, beatmapId } of slots) {
    if (seen.has(beatmapId)) {
      throw new UserError(
        `${beatmapId} numaralı map iki slotta var (${seen.get(beatmapId)} ve ${slot}).`,
        'Her map havuzda yalnızca bir kez olabilir.',
      );
    }
    seen.set(beatmapId, slot);
  }
  return slots;
}

/**
 * Havuz adını doğrular: 1–64 karakter, satır sonu yok, baş/son boşluk kırpılır.
 * @param {string | null | undefined} raw
 * @returns {string}
 */
export function validatePoolName(raw) {
  const name = String(raw ?? '').trim();
  if (name.length === 0 || name.length > POOL_NAME_MAX || /[\r\n\0`]/.test(name)) {
    throw new UserError(
      `\`ad\` 1–${POOL_NAME_MAX} karakter olmalı ve satır sonu veya \` içermemeli.`,
      'Kısa bir ad yaz (ör. `Başlangıç 1000`).',
    );
  }
  return name;
}

/**
 * Maç ELO'suna en yakın `n` havuz (saf). Eşit uzaklıkta düşük ELO'lu, sonra eski (küçük ID) önce.
 * @template {{ id: number, elo: number }} P
 * @param {number} elo
 * @param {number} n
 * @param {P[]} pools
 * @returns {P[]}
 */
export function nearestPools(elo, n, pools) {
  if (!Number.isFinite(elo) || !Number.isInteger(n) || n <= 0) return [];
  return [...pools]
    .sort((a, b) => Math.abs(a.elo - elo) - Math.abs(b.elo - elo) || a.elo - b.elo || a.id - b.id)
    .slice(0, n);
}

/** @returns {UserError} */
export const poolNotFound = () =>
  new UserError('Bu havuz bulunamadı.', 'Havuzu listeden seç; tüm havuzlar için `/havuz liste`.');

/**
 * @param {object} deps
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {{ getBeatmaps: (ids: number[]) => Promise<Map<number, import('./osuApi.js').OsuBeatmap>> }} deps.osuApi
 */
export function createMapPoolService({ repos, osuApi }) {
  return {
    /**
     * `/havuz ekle`: girdiyi doğrular, map'leri osu! API'den kontrol eder ve havuzu kaydeder.
     * Yetki (Sunucuyu Yönet) komutta kontrol edilir.
     * @param {object} input
     * @param {string} input.guildId
     * @param {string} input.actorId
     * @param {string} input.name
     * @param {number} input.elo
     * @param {Partial<Record<'nm' | 'hd' | 'hr' | 'dt' | 'fm' | 'tb', string | null>>} input.form
     * @returns {Promise<import('../db/repositories/mapPoolRepository.js').MapPoolWithMaps>}
     * @throws {UserError}
     */
    async add({ guildId, actorId, name: rawName, elo, form }) {
      const name = validatePoolName(rawName);
      if (!Number.isInteger(elo) || elo < POOL_ELO_MIN || elo > POOL_ELO_MAX) {
        throw new UserError(
          `\`elo\` ${POOL_ELO_MIN}–${POOL_ELO_MAX} arası bir tam sayı olmalı.`,
          'Havuzun hitap ettiği ELO’yu yaz (ör. 1000).',
        );
      }
      const slots = buildSlots(form);
      if (repos.mapPools.findByName(guildId, name)) {
        throw new UserError(
          `**${name}** adında bir havuz zaten var.`,
          'Başka bir ad seç veya eskisini `/havuz sil` ile kaldır.',
        );
      }

      let found;
      try {
        found = await osuApi.getBeatmaps(slots.map((s) => s.beatmapId));
      } catch (error) {
        throw toUserError(error);
      }
      const missing = slots.filter((s) => !found.has(s.beatmapId));
      if (missing.length > 0) {
        throw new UserError(
          `osu!’da bulunamayan map: ${missing.map((s) => `${s.slot} (${s.beatmapId})`).join(', ')}.`,
          'Beatmap ID’sini (beatmapset değil, zorluk ID’si) kontrol et: bağlantıdaki `#osu/` sonrası sayı.',
        );
      }
      const wrongMode = slots.filter((s) => found.get(s.beatmapId).mode !== 'osu');
      if (wrongMode.length > 0) {
        throw new UserError(
          `osu!standard olmayan map: ${wrongMode.map((s) => `${s.slot} (${s.beatmapId})`).join(', ')}.`,
          'Yalnızca osu!standard zorlukları ekleyebilirsin.',
        );
      }

      const maps = slots.map(({ slot, beatmapId }) => {
        const { artist, title, version, stars } = found.get(beatmapId);
        return { slot, beatmapId, artist, title, version, stars };
      });
      const result = repos.transactions.createPool(guildId, {
        name,
        elo,
        createdBy: actorId,
        maps,
      });
      if (!result.ok) {
        throw new UserError(
          `**${name}** adında bir havuz zaten var.`,
          'Başka bir ad seç veya eskisini `/havuz sil` ile kaldır.',
        );
      }
      return repos.mapPools.findById(guildId, result.poolId);
    },

    /**
     * Seçeneğin değeri (otomatik tamamlamadan ID ya da elle yazılmış ad) → havuz.
     * @param {string} guildId
     * @param {string | null} value
     * @returns {import('../db/repositories/mapPoolRepository.js').MapPoolWithMaps}
     * @throws {UserError}
     */
    resolve(guildId, value) {
      const raw = String(value ?? '').trim();
      const pool = /^\d{1,10}$/.test(raw)
        ? (repos.mapPools.findById(guildId, Number(raw)) ?? repos.mapPools.findByName(guildId, raw))
        : repos.mapPools.findByName(guildId, raw);
      if (!pool) throw poolNotFound();
      return pool;
    },

    /**
     * `/havuz sil` onayı: havuz ve slotları silinir (maç geçmişindeki başvuru boşalır).
     * @param {{ guildId: string, poolId: number, actorId: string }} input
     * @returns {{ name: string }}
     */
    remove({ guildId, poolId, actorId }) {
      const result = repos.transactions.deletePool(guildId, { poolId, actorId });
      if (!result.ok) throw poolNotFound();
      return { name: result.name };
    },
  };
}
