import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import { createMapPoolService } from '../../src/services/mapPoolService.js';
import { OsuApiError } from '../../src/services/osuApi.js';
import { toUserError } from '../../src/services/osuErrors.js';
import { importPools, parseImportFile } from '../../src/services/poolImport.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';

const ACTOR = 'lumia';
const ROMAI_FILE = new URL('../../data/havuzlar/romai-1400-1500.json', import.meta.url);

/** Her ID'yi osu!standard map olarak bulan sahte osu! API. */
const fakeOsuApi = () => ({
  getBeatmaps: vi.fn(
    async (ids) =>
      new Map(
        ids.map((id) => [
          id,
          { beatmapId: id, mode: 'osu', artist: 'A', title: 'T', version: 'V', stars: 5.5 },
        ]),
      ),
  ),
});

const setup = (osuApi = fakeOsuApi()) => {
  const { repos, close } = createTestDb();
  const pools = createMapPoolService({ repos, osuApi });
  const service = {
    add: pools.add,
    exists: (guildId, name) => Boolean(repos.mapPools.findByName(guildId, name)),
  };
  return { repos, close, osuApi, service };
};

describe('parseImportFile', () => {
  it('havuzlar listesini okur; slot anahtarları isteğe bağlı', () => {
    expect(parseImportFile({ havuzlar: [{ ad: 'X', elo: 1400, nm: [1, 2], tb: [3] }] })).toEqual([
      { ad: 'X', elo: 1400, nm: [1, 2], tb: [3] },
    ]);
  });

  it('bozuk biçimi hangi havuzda olduğunu söyleyerek reddeder', () => {
    expect(() => parseImportFile({})).toThrow(/"havuzlar" listesi/);
    expect(() => parseImportFile({ havuzlar: [] })).toThrow(/"havuzlar" listesi/);
    expect(() => parseImportFile({ havuzlar: [{ ad: 'X', elo: '1400' }] })).toThrow(
      /havuzlar\[0\].*tam sayı/,
    );
    expect(() => parseImportFile({ havuzlar: [{ ad: 'X', elo: 1400, nm: [1, -2] }] })).toThrow(
      /havuzlar\[0\] \(X\): "nm"/,
    );
    expect(() => parseImportFile({ havuzlar: [{ ad: 'X', elo: 1400, nm: '1 2' }] })).toThrow(
      /"nm"/,
    );
  });
});

describe('importPools', () => {
  it('havuzları ekler, tekrar çalıştırınca atlar; yalnızca verilen sunucuya yazar', async () => {
    const { repos, close, osuApi, service } = setup();
    const pools = [
      { ad: 'Bir', elo: 1400, nm: [1, 2], hd: [3] },
      { ad: 'İki', elo: 1450, nm: [4], tb: [5] },
    ];
    const pause = vi.fn(async () => {});
    const first = await importPools({ pools, guildId: GUILD_A, actorId: ACTOR, service, pause });
    expect(first).toEqual({ eklendi: 2, zaten_var: 0, atlandi: 0 });
    expect(pause).toHaveBeenCalledTimes(1);
    expect(repos.mapPools.findByName(GUILD_A, 'iki').maps.map((m) => m.slot)).toEqual([
      'NM1',
      'TB',
    ]);
    expect(repos.mapPools.findByName(GUILD_B, 'Bir')).toBeUndefined();

    const again = await importPools({ pools, guildId: GUILD_A, actorId: ACTOR, service });
    expect(again).toEqual({ eklendi: 0, zaten_var: 2, atlandi: 0 });
    expect(osuApi.getBeatmaps).toHaveBeenCalledTimes(2);
    close();
  });

  it('kurala uymayan havuz atlanır, nedeni bildirilir, diğerleri eklenir', async () => {
    const { close, service } = setup();
    const events = [];
    const summary = await importPools({
      pools: [
        { ad: 'Fazla NM', elo: 1400, nm: [1, 2, 3, 4, 5, 6, 7] },
        { ad: 'Düşük ELO', elo: 50, nm: [8] },
        { ad: 'Tamam', elo: 1400, nm: [9] },
      ],
      guildId: GUILD_A,
      actorId: ACTOR,
      service,
      onResult: (e) => events.push([e.pool.ad, e.status, e.reason ?? null]),
    });
    expect(summary).toEqual({ eklendi: 1, zaten_var: 0, atlandi: 2 });
    expect(events[0]).toEqual(['Fazla NM', 'atlandi', expect.stringMatching(/`nm` için/)]);
    expect(events[1]).toEqual(['Düşük ELO', 'atlandi', expect.stringMatching(/`elo`/)]);
    expect(events[2]).toEqual(['Tamam', 'eklendi', null]);
    close();
  });

  it('osu! API hatası yüklemeyi durdurur (her havuzu "atlandı" saymaz)', async () => {
    const osuApi = {
      getBeatmaps: vi.fn(async () => {
        throw new OsuApiError('unavailable', 'kapalı');
      }),
    };
    const { repos, close, service } = setup(osuApi);
    await expect(
      importPools({
        pools: [
          { ad: 'A', elo: 1400, nm: [1] },
          { ad: 'B', elo: 1400, nm: [2] },
        ],
        guildId: GUILD_A,
        actorId: ACTOR,
        service,
      }),
    ).rejects.toThrow(UserError);
    expect(osuApi.getBeatmaps).toHaveBeenCalledTimes(1);
    expect(repos.mapPools.listForMatching(GUILD_A)).toEqual([]);
    close();
  });

  it('toUserError kaynak hatayı cause olarak taşır', () => {
    const source = new OsuApiError('rate_limited', 'x', { retryAfterSeconds: 5 });
    const converted = toUserError(source);
    expect(converted).toBeInstanceOf(UserError);
    expect(converted.cause).toBe(source);
  });
});

describe('RomAI 1400–1500 dosyası', () => {
  it('121 havuzun hepsi bizim kurallarımızdan geçer', async () => {
    const pools = parseImportFile(JSON.parse(readFileSync(ROMAI_FILE, 'utf8')));
    expect(pools).toHaveLength(121);
    expect(pools.every((p) => p.elo >= 1400 && p.elo <= 1500)).toBe(true);

    const { repos, close, service } = setup();
    const summary = await importPools({ pools, guildId: GUILD_A, actorId: ACTOR, service });
    expect(summary).toEqual({ eklendi: 121, zaten_var: 0, atlandi: 0 });
    expect(repos.mapPools.listForMatching(GUILD_A)).toHaveLength(121);
    close();
  });
});
