import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import { OsuApiError } from '../../src/services/osuApi.js';
import {
  buildSlots,
  createMapPoolService,
  nearestPools,
  parseBeatmapIds,
  validatePoolName,
} from '../../src/services/mapPoolService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';

const ADMIN = '100000000000000009';

describe('nearestPools (saf)', () => {
  const pools = [
    { id: 1, elo: 800 },
    { id: 2, elo: 1000 },
    { id: 3, elo: 1200 },
    { id: 4, elo: 1500 },
    { id: 5, elo: 1000 },
    { id: 6, elo: 2000 },
  ];

  it('maç ELO’suna en yakın n havuz, yakından uzağa', () => {
    expect(nearestPools(1050, 3, pools).map((p) => p.id)).toEqual([2, 5, 3]);
    expect(nearestPools(1900, 2, pools).map((p) => p.id)).toEqual([6, 4]);
  });

  it('eşit uzaklıkta düşük ELO, sonra eski havuz önce', () => {
    expect(nearestPools(1100, 4, pools).map((p) => p.id)).toEqual([2, 5, 3, 1]);
  });

  it('havuz sayısından fazla n hepsini; geçersiz girdi boş liste; giriş dizisi değişmez', () => {
    const copy = [...pools];
    expect(nearestPools(0, 10, pools)).toHaveLength(6);
    expect(nearestPools(1000, 0, pools)).toEqual([]);
    expect(nearestPools(Number.NaN, 3, pools)).toEqual([]);
    expect(nearestPools(1000, 3, [])).toEqual([]);
    expect(pools).toEqual(copy);
  });
});

describe('parseBeatmapIds / buildSlots / validatePoolName', () => {
  it('sayı ve osu! bağlantıları; boşluk/virgül ayracı', () => {
    expect(
      parseBeatmapIds(
        '129891, https://osu.ppy.sh/b/658127 https://osu.ppy.sh/beatmapsets/292301#osu/658128 https://osu.ppy.sh/beatmaps/7',
        'nm',
      ),
    ).toEqual([129891, 658127, 658128, 7]);
    expect(parseBeatmapIds(null, 'hd')).toEqual([]);
    expect(() => parseBeatmapIds('12 abc', 'hr')).toThrow(/`hr` içinde tanınmayan/);
    expect(() => parseBeatmapIds('https://evil.example/b/1', 'nm')).toThrow(UserError);
  });

  it('slotlar sırayla numaralanır; TB tek', () => {
    expect(buildSlots({ nm: '1 2', hd: '3', dt: '4', tb: '5' })).toEqual([
      { slot: 'NM1', beatmapId: 1 },
      { slot: 'NM2', beatmapId: 2 },
      { slot: 'HD1', beatmapId: 3 },
      { slot: 'DT1', beatmapId: 4 },
      { slot: 'TB', beatmapId: 5 },
    ]);
  });

  it('sınır dışı sayı ve tekrar eden map hangi seçenek olduğunu söyler', () => {
    expect(() => buildSlots({ nm: '' })).toThrow(/`nm` için 1–6/);
    expect(() => buildSlots({ nm: '1 2 3 4 5 6 7' })).toThrow(/`nm`/);
    expect(() => buildSlots({ nm: '1', hd: '2 3 4 5 6' })).toThrow(/`hd` için en fazla 4/);
    expect(() => buildSlots({ nm: '1', tb: '2 3' })).toThrow(/`tb`/);
    expect(() => buildSlots({ nm: '1 2', hr: '2' })).toThrow(/NM2 ve HR1/);
  });

  it('ad: kırpılır, 1–64, satır sonu yok', () => {
    expect(validatePoolName('  Başlangıç 1000 ')).toBe('Başlangıç 1000');
    for (const bad of ['', '   ', 'x'.repeat(65), 'a\nb', 'a`b']) {
      expect(() => validatePoolName(bad)).toThrow(/`ad`/);
    }
  });
});

describe('createMapPoolService', () => {
  let t, osuApi, service;
  const beatmap = (id, mode = 'osu') => [
    id,
    {
      beatmapId: id,
      mode,
      artist: 'xi',
      title: `Map ${id}`,
      version: 'Insane',
      stars: 5 + id / 10,
    },
  ];
  beforeEach(() => {
    t = createTestDb();
    osuApi = {
      getBeatmaps: vi.fn(async (ids) => new Map(ids.map((id) => beatmap(id)))),
    };
    service = createMapPoolService({ repos: t.repos, osuApi });
  });
  afterEach(() => t.close());

  const add = (overrides = {}) =>
    service.add({
      guildId: GUILD_A,
      actorId: ADMIN,
      name: 'Başlangıç',
      elo: 1000,
      form: { nm: '1 2 3', hd: '4', hr: '5', dt: '6', fm: '7', tb: '8' },
      ...overrides,
    });

  it('map’ler tek istekte doğrulanır; havuz, slotlar, önbellek ve denetim kaydı yazılır', async () => {
    const pool = await add();
    expect(osuApi.getBeatmaps).toHaveBeenCalledOnce();
    expect(osuApi.getBeatmaps).toHaveBeenCalledWith([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(pool).toMatchObject({ guildId: GUILD_A, name: 'Başlangıç', elo: 1000, mapCount: 8 });
    expect(pool.maps.map((m) => m.slot)).toEqual([
      'NM1',
      'NM2',
      'NM3',
      'HD1',
      'HR1',
      'DT1',
      'FM1',
      'TB',
    ]);
    expect(pool.maps[0]).toEqual({
      slot: 'NM1',
      beatmapId: 1,
      artist: 'xi',
      title: 'Map 1',
      version: 'Insane',
      stars: 5.1,
    });
    const audit = t.db
      .prepare("SELECT actor_discord_id AS a, details FROM audit_log WHERE action = 'havuz_ekle'")
      .get();
    expect(audit.a).toBe(ADMIN);
    expect(JSON.parse(audit.details).slots).toContain('TB:8');
  });

  it('osu!’da olmayan veya osu!standard olmayan map reddedilir; hiçbir şey yazılmaz', async () => {
    osuApi.getBeatmaps.mockResolvedValueOnce(new Map([beatmap(1), beatmap(3)]));
    await expect(add({ form: { nm: '1 2 3' } })).rejects.toThrow(/bulunamayan map: NM2 \(2\)/);
    osuApi.getBeatmaps.mockResolvedValueOnce(new Map([beatmap(1), beatmap(2, 'mania')]));
    await expect(add({ form: { nm: '1 2' } })).rejects.toThrow(/osu!standard olmayan map: NM2/);
    expect(t.repos.mapPools.page(GUILD_A).total).toBe(0);
  });

  it('osu! hatası kullanıcı hatasına çevrilir', async () => {
    osuApi.getBeatmaps.mockRejectedValueOnce(
      new OsuApiError('rate_limited', 'x', { retryAfterSeconds: 9 }),
    );
    await expect(add()).rejects.toThrow(/çok fazla istek/);
  });

  it('ad sunucuda benzersiz (büyük/küçük harf duyarsız); başka sunucuda aynı ad serbest', async () => {
    await add();
    await expect(add({ name: 'BAŞLANGIÇ' })).rejects.toThrow(/zaten var/);
    expect(osuApi.getBeatmaps).toHaveBeenCalledOnce(); // ikinci denemede API'ye gidilmedi
    await expect(add({ guildId: GUILD_B })).resolves.toMatchObject({ guildId: GUILD_B });
  });

  it('elo sınırı', async () => {
    await expect(add({ elo: 50 })).rejects.toThrow(/`elo`/);
    await expect(add({ elo: 1000.5 })).rejects.toThrow(/`elo`/);
  });

  it('resolve: ID veya ad; başka sunucunun havuzu bulunamaz', async () => {
    const pool = await add();
    expect(service.resolve(GUILD_A, String(pool.id)).id).toBe(pool.id);
    expect(service.resolve(GUILD_A, 'başlangıç').id).toBe(pool.id);
    expect(() => service.resolve(GUILD_B, String(pool.id))).toThrow(/bulunamadı/);
  });

  it('remove: havuz ve slotlar silinir, maçtaki başvuru boşalır, denetim kaydı', async () => {
    const pool = await add();
    const p1 = t.repos.players.getOrCreate('200000000000000001');
    const p2 = t.repos.players.getOrCreate('200000000000000002');
    for (const [p, n] of [
      [p1, 1],
      [p2, 2],
    ]) {
      t.repos.players.linkOsuAccount(p.id, {
        osuUserId: n,
        username: `o${n}`,
        countryCode: 'TR',
        rank: 1,
        pp: 1,
        avatarUrl: null,
      });
    }
    const { matchId } = t.repos.transactions.createRankedMatch(GUILD_A, {
      mode: '1v1',
      teams: [[p1.id], [p2.id]],
    });
    expect(t.repos.rankedMatches.setPool(GUILD_A, matchId, pool.id)).toBe(true);
    expect(t.repos.rankedMatches.findById(GUILD_A, matchId)).toMatchObject({
      mapPoolName: 'Başlangıç',
      mapPoolElo: 1000,
    });

    expect(() => service.remove({ guildId: GUILD_B, poolId: pool.id, actorId: ADMIN })).toThrow(
      /bulunamadı/,
    );
    expect(service.remove({ guildId: GUILD_A, poolId: pool.id, actorId: ADMIN })).toEqual({
      name: 'Başlangıç',
    });
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM map_pool_maps').get().n).toBe(0);
    expect(t.repos.rankedMatches.findById(GUILD_A, matchId)).toMatchObject({
      mapPoolId: null,
      mapPoolName: null,
    });
    expect(
      t.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'havuz_sil'").get().n,
    ).toBe(1);
  });

  it('başka sunucunun havuzu maça bağlanamaz', async () => {
    const pool = await add({ guildId: GUILD_B });
    const p1 = t.repos.players.getOrCreate('200000000000000001');
    const p2 = t.repos.players.getOrCreate('200000000000000002');
    for (const [p, n] of [
      [p1, 1],
      [p2, 2],
    ]) {
      t.repos.players.linkOsuAccount(p.id, {
        osuUserId: n,
        username: `o${n}`,
        countryCode: 'TR',
        rank: 1,
        pp: 1,
        avatarUrl: null,
      });
    }
    const { matchId } = t.repos.transactions.createRankedMatch(GUILD_A, {
      mode: '1v1',
      teams: [[p1.id], [p2.id]],
    });
    expect(t.repos.rankedMatches.setPool(GUILD_A, matchId, pool.id)).toBe(false);
  });
});

describe('mapPoolRepository', () => {
  let t;
  beforeEach(() => {
    t = createTestDb();
  });
  afterEach(() => t.close());

  const create = (guildId, name, elo) =>
    t.repos.transactions.createPool(guildId, {
      name,
      elo,
      createdBy: ADMIN,
      maps: [{ slot: 'NM1', beatmapId: elo, artist: 'a', title: 't', version: 'v', stars: 1 }],
    }).poolId;

  it('liste ELO sırasıyla, sayfalı; arama ve eşleşme listesi sunucuyla sınırlı', () => {
    for (let i = 0; i < 12; i++) create(GUILD_A, `Havuz ${i}`, 2000 - i * 100);
    create(GUILD_B, 'Öteki', 1000);
    const first = t.repos.mapPools.page(GUILD_A);
    expect(first).toMatchObject({ total: 12, page: 1, pageSize: 10 });
    expect(first.items[0]).toMatchObject({ name: 'Havuz 11', elo: 900, mapCount: 1 });
    expect(t.repos.mapPools.page(GUILD_A, { page: 2 }).items).toHaveLength(2);
    expect(t.repos.mapPools.search(GUILD_A, 'havuz 1').map((p) => p.name)).toEqual([
      'Havuz 11',
      'Havuz 10',
      'Havuz 1',
    ]);
    expect(t.repos.mapPools.search(GUILD_A, '%')).toEqual([]);
    expect(t.repos.mapPools.listForMatching(GUILD_B)).toEqual([
      { id: expect.any(Number), name: 'Öteki', elo: 1000 },
    ]);
  });

  it('şema: geçersiz slot ve aynı map iki kez reddedilir', () => {
    const id = create(GUILD_A, 'X', 1000);
    const insert = t.db.prepare(
      "INSERT INTO map_pool_maps (pool_id, slot, beatmap_id, artist, title, version, stars) VALUES (?, ?, ?, 'a', 't', 'v', 1)",
    );
    expect(() => insert.run(id, 'NM7', 5)).toThrow(/CHECK/);
    expect(() => insert.run(id, 'EZ1', 5)).toThrow(/CHECK/);
    expect(() => insert.run(id, 'HD1', 1000)).toThrow(/UNIQUE/);
    expect(() =>
      t.repos.transactions.createPool(GUILD_A, {
        name: 'x',
        elo: 1000,
        createdBy: ADMIN,
        maps: [],
      }),
    ).toThrow();
  });
});
