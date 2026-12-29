/**
 * map_pools ve map_pool_maps tabloları (Faz 8). Havuz + slotların yazımı ve silme
 * `poolTransactions.js` içindedir (çok tablolu); bu dosya okur. Her sorgu `guild_id` ile sınırlıdır.
 */
import { foldForSearch } from '../../lib/searchText.js';
import { escapeLike, normalizePage } from '../pagination.js';

/** Slot sırası: önce mod grubu, sonra numara (NM1, NM2, …, HD1, …, TB). */
export const SLOT_GROUPS = Object.freeze(
  /** @type {const} */ (['NM', 'HD', 'HR', 'DT', 'FM', 'TB']),
);

/**
 * @typedef {object} PoolMap
 * @property {string} slot `NM1`, `HD2`, `TB` …
 * @property {number} beatmapId
 * @property {string} artist
 * @property {string} title
 * @property {string} version Zorluk adı
 * @property {number} stars osu! yıldız (mod uygulanmamış)
 */

/**
 * @typedef {object} MapPool
 * @property {number} id
 * @property {string} guildId
 * @property {string} name
 * @property {number} elo
 * @property {string} createdBy
 * @property {string} createdAt
 * @property {number} mapCount
 */

/** @typedef {MapPool & { maps: PoolMap[] }} MapPoolWithMaps */

const POOL_COLUMNS = `
  p.id, p.guild_id AS guildId, p.name, p.elo, p.created_by AS createdBy, p.created_at AS createdAt,
  (SELECT COUNT(*) FROM map_pool_maps x WHERE x.pool_id = p.id) AS mapCount`;

// SQL'de slot sırası: grup (SLOT_GROUPS sırası) + numara.
const SLOT_ORDER = `CASE substr(slot, 1, 2)
  WHEN 'NM' THEN 1 WHEN 'HD' THEN 2 WHEN 'HR' THEN 3 WHEN 'DT' THEN 4 WHEN 'FM' THEN 5 ELSE 6 END,
  slot`;

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createMapPoolRepository(db) {
  const selectById = db.prepare(
    `SELECT ${POOL_COLUMNS} FROM map_pools p WHERE p.guild_id = ? AND p.id = ?`,
  );
  const selectMaps = db.prepare(`
    SELECT slot, beatmap_id AS beatmapId, artist, title, version, stars
      FROM map_pool_maps WHERE pool_id = ? ORDER BY ${SLOT_ORDER}`);
  const selectByName = db.prepare(
    `SELECT p.id FROM map_pools p WHERE p.guild_id = ? AND lumia_fold(p.name) = ?`,
  );
  const selectPage = db.prepare(`
    SELECT ${POOL_COLUMNS} FROM map_pools p WHERE p.guild_id = @guildId
     ORDER BY p.elo, p.name COLLATE NOCASE LIMIT @limit OFFSET @offset`);
  const selectCount = db.prepare('SELECT COUNT(*) AS n FROM map_pools WHERE guild_id = ?');
  const selectSearch = db.prepare(`
    SELECT p.id, p.name, p.elo FROM map_pools p
     WHERE p.guild_id = @guildId AND lumia_fold(p.name) LIKE @pattern ESCAPE '\\'
     ORDER BY p.elo, p.name COLLATE NOCASE LIMIT @limit`);
  // Eşleşmede havuz seçimi için tek sorgu: yalnızca gereken kolonlar.
  const selectForMatching = db.prepare(
    'SELECT id, name, elo FROM map_pools WHERE guild_id = ? ORDER BY id',
  );

  return {
    /**
     * Havuzu slotlarıyla okur.
     * @param {string} guildId
     * @param {number} id
     * @returns {MapPoolWithMaps | undefined}
     */
    findById(guildId, id) {
      const pool = selectById.get(guildId, id);
      return pool && { ...pool, maps: selectMaps.all(pool.id) };
    },

    /**
     * Ada göre: Türkçe harf ve büyük/küçük harf duyarsız (`Kış` = `KIŞ` = `kis`).
     * @param {string} guildId
     * @param {string} name
     * @returns {MapPoolWithMaps | undefined}
     */
    findByName(guildId, name) {
      const row = selectByName.get(guildId, foldForSearch(name.trim()));
      return row && this.findById(guildId, row.id);
    },

    /**
     * `/havuz liste`: ELO'ya göre sıralı, sayfalı.
     * @param {string} guildId
     * @param {import('../pagination.js').PageOptions} [options]
     * @returns {import('../pagination.js').Page<MapPool>}
     */
    page(guildId, options) {
      const { page, pageSize, limit, offset } = normalizePage(options);
      const items = selectPage.all({ guildId, limit, offset });
      return { items, total: selectCount.get(guildId).n, page, pageSize };
    },

    /**
     * Otomatik tamamlama: adında metin geçen havuzlar.
     * @param {string} guildId
     * @param {string} text
     * @param {number} [limit]
     * @returns {{ id: number, name: string, elo: number }[]}
     */
    search(guildId, text, limit = 25) {
      const pattern = `%${escapeLike(foldForSearch(String(text ?? '').trim()))}%`;
      return selectSearch.all({ guildId, pattern, limit });
    },

    /**
     * Eşleşmede `nearestPools` için sunucudaki tüm havuzlar (id, ad, ELO).
     * @param {string} guildId
     * @returns {{ id: number, name: string, elo: number }[]}
     */
    listForMatching(guildId) {
      return selectForMatching.all(guildId);
    },
  };
}
