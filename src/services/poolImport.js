/**
 * Dosyadan toplu havuz yükleme (Faz 8): `npm run havuz-yukle -- <dosya.json>`.
 * Her havuz `/havuz ekle` ile aynı yoldan (`mapPoolService.add`) geçer: ad/ELO/slot kuralları
 * ve map'lerin osu! API'den doğrulanması aynıdır. Aynı adlı havuz atlanır, böylece betik
 * tekrar çalıştırılabilir.
 */
import { UserError } from '../lib/errors.js';

const SLOT_KEYS = /** @type {const} */ (['nm', 'hd', 'hr', 'dt', 'fm', 'tb']);
export const MAX_IMPORT_POOLS = 500;

/**
 * @typedef {object} ImportPool
 * @property {string} ad
 * @property {number} elo
 * @property {number[]} [nm]
 * @property {number[]} [hd]
 * @property {number[]} [hr]
 * @property {number[]} [dt]
 * @property {number[]} [fm]
 * @property {number[]} [tb]
 */

/**
 * Dosya içeriğini doğrular ve havuz listesine çevirir (saf).
 * @param {unknown} doc `JSON.parse` sonucu
 * @returns {ImportPool[]}
 * @throws {Error} Biçim hatası (hangi havuzda olduğu yazılır)
 */
export function parseImportFile(doc) {
  const list = /** @type {any} */ (doc)?.havuzlar;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_IMPORT_POOLS) {
    throw new Error(`Dosyada 1–${MAX_IMPORT_POOLS} havuzluk bir "havuzlar" listesi olmalı.`);
  }
  return list.map((raw, index) => {
    const where = `havuzlar[${index}]`;
    if (typeof raw?.ad !== 'string' || !Number.isInteger(raw.elo)) {
      throw new Error(`${where}: "ad" metin, "elo" tam sayı olmalı.`);
    }
    const pool = { ad: raw.ad, elo: raw.elo };
    for (const key of SLOT_KEYS) {
      const ids = raw[key];
      if (ids === undefined) continue;
      if (!Array.isArray(ids) || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
        throw new Error(`${where} (${raw.ad}): "${key}" pozitif tam sayı listesi olmalı.`);
      }
      pool[key] = ids;
    }
    return pool;
  });
}

/** @param {ImportPool} pool */
const toForm = (pool) =>
  Object.fromEntries(SLOT_KEYS.map((key) => [key, pool[key]?.join(' ') ?? null]));

/**
 * Havuzları sırayla ekler. Kullanıcı hatası (ad kullanımda, map bulunamadı …) o havuzu atlar;
 * başka hata (osu! API'ye ulaşılamıyor — `cause` dolu UserError —, veritabanı) yüklemeyi durdurur.
 * @param {object} input
 * @param {ImportPool[]} input.pools
 * @param {string} input.guildId
 * @param {string} input.actorId
 * @param {{ add: Function, exists: (guildId: string, name: string) => boolean }} input.service
 * @param {(event: { pool: ImportPool, status: 'eklendi' | 'zaten_var' | 'atlandi', reason?: string }) => void} [input.onResult]
 * @param {() => Promise<void>} [input.pause] İki osu! API isteği arası bekleme
 * @returns {Promise<{ eklendi: number, zaten_var: number, atlandi: number }>}
 */
export async function importPools({ pools, guildId, actorId, service, onResult, pause }) {
  const summary = { eklendi: 0, zaten_var: 0, atlandi: 0 };
  let calledApi = false;
  for (const pool of pools) {
    let event;
    if (service.exists(guildId, pool.ad.trim())) {
      event = { pool, status: /** @type {const} */ ('zaten_var') };
    } else {
      if (calledApi && pause) await pause();
      calledApi = true;
      try {
        await service.add({ guildId, actorId, name: pool.ad, elo: pool.elo, form: toForm(pool) });
        event = { pool, status: /** @type {const} */ ('eklendi') };
      } catch (error) {
        // osu! API'ye ulaşılamıyor (cause dolu): sonraki havuzlar da başarısız olur, dur.
        if (!(error instanceof UserError) || error.cause) throw error;
        event = { pool, status: /** @type {const} */ ('atlandi'), reason: error.what };
      }
    }
    summary[event.status] += 1;
    onResult?.(event);
  }
  return summary;
}
