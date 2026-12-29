/**
 * Mappool'ların çok tablolu işlemleri (Faz 8): havuz + slotlar + denetim kaydı tek IMMEDIATE
 * transaction'da. Beklenen durumlar `{ ok: false, reason }` döner; doğrulama (slotlar, map'lerin
 * osu! API'de var olması) servis katmanında yapılır.
 */

/**
 * @typedef {object} CreatePoolInput
 * @property {string} name
 * @property {number} elo
 * @property {string} createdBy
 * @property {import('./repositories/mapPoolRepository.js').PoolMap[]} maps
 */

/**
 * @param {import('better-sqlite3').Database} db
 * @param {Omit<import('./index.js').Repositories, 'transactions'>} repos
 */
export function createPoolTransactions(db, repos) {
  const insertPool = db.prepare(`
    INSERT INTO map_pools (guild_id, name, elo, created_by) VALUES (@guildId, @name, @elo, @createdBy)`);
  const insertMap = db.prepare(`
    INSERT INTO map_pool_maps (pool_id, slot, beatmap_id, artist, title, version, stars)
    VALUES (@poolId, @slot, @beatmapId, @artist, @title, @version, @stars)`);
  const deletePool = db.prepare('DELETE FROM map_pools WHERE guild_id = ? AND id = ?');

  /**
   * @param {string} guildId
   * @param {CreatePoolInput} input
   * @returns {{ ok: true, poolId: number } | { ok: false, reason: 'ad_kullanimda' }}
   */
  function createPoolTx(guildId, { name, elo, createdBy, maps }) {
    if (maps.length === 0) throw new Error('Havuzda en az bir map olmalı');
    if (repos.mapPools.findByName(guildId, name)) return { ok: false, reason: 'ad_kullanimda' };
    const poolId = Number(insertPool.run({ guildId, name, elo, createdBy }).lastInsertRowid);
    for (const map of maps) insertMap.run({ poolId, ...map });
    repos.audit.log({
      guildId,
      actorId: createdBy,
      action: 'havuz_ekle',
      targetType: 'map_pool',
      targetId: poolId,
      details: { name, elo, slots: maps.map((m) => `${m.slot}:${m.beatmapId}`) },
    });
    return { ok: true, poolId };
  }

  /**
   * @param {string} guildId
   * @param {{ poolId: number, actorId: string }} input
   * @returns {{ ok: true, name: string } | { ok: false, reason: 'havuz_bulunamadi' }}
   */
  function deletePoolTx(guildId, { poolId, actorId }) {
    const pool = repos.mapPools.findById(guildId, poolId);
    if (!pool) return { ok: false, reason: 'havuz_bulunamadi' };
    // Slotlar ON DELETE CASCADE ile, maçlardaki başvuru ON DELETE SET NULL ile temizlenir.
    deletePool.run(guildId, poolId);
    repos.audit.log({
      guildId,
      actorId,
      action: 'havuz_sil',
      targetType: 'map_pool',
      targetId: poolId,
      details: { name: pool.name, elo: pool.elo },
    });
    return { ok: true, name: pool.name };
  }

  const createPool = db.transaction(createPoolTx);
  const removePool = db.transaction(deletePoolTx);

  return {
    /**
     * Havuzu slotlarıyla kaydeder. Ad bu sunucuda kullanılıyorsa `ad_kullanimda`.
     * @param {string} guildId
     * @param {CreatePoolInput} input
     */
    createPool(guildId, input) {
      return createPool.immediate(guildId, input);
    },

    /**
     * Havuzu siler (slotlar da). Başka sunucunun havuzu bulunamaz.
     * @param {string} guildId
     * @param {{ poolId: number, actorId: string }} input
     */
    deletePool(guildId, input) {
      return removePool.immediate(guildId, input);
    },
  };
}
