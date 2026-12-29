import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import { OsuApiError, PROFILE_CACHE_TTL_MS } from '../../src/services/osuApi.js';
import { createProfileService } from '../../src/services/profileService.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';
import { linkedPlayer } from '../helpers/fixtures.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';

let t, clock, osuApi, service, player;
beforeEach(() => {
  t = createTestDb();
  player = linkedPlayer(t, 1); // osu_synced_at = şimdi (gerçek saat)
  clock = Date.parse(player.osuSyncedAt);
  osuApi = {
    getUser: vi.fn(async () => ({
      osuUserId: player.osuUserId,
      username: 'yeniAd',
      countryCode: 'DE',
      rank: 42,
      pp: 9000.4,
      avatarUrl: 'https://a.ppy.sh/5001',
      location: null,
      interests: null,
    })),
  };
  service = createProfileService({
    repos: t.repos,
    osuApi,
    now: () => clock,
    logger: { warn: vi.fn() },
  });
});
afterEach(() => t.close());

const get = (overrides = {}) =>
  service.getProfile({ discordId: player.discordId, guildId: GUILD_A, isSelf: true, ...overrides });

describe('getProfile', () => {
  it('önbellek tazeyse osu! çağrılmaz, defer edilmez; ELO başlangıç değerinde', async () => {
    const beforeFetch = vi.fn();
    const view = await get({ beforeFetch });

    expect(osuApi.getUser).not.toHaveBeenCalled();
    expect(beforeFetch).not.toHaveBeenCalled();
    expect(view).toMatchObject({
      username: 'oyuncu1',
      osuRank: 1000,
      stale: false,
      ratings: {
        '1v1': { elo: STARTING_ELO, matchesPlayed: 0, rank: null },
        '2v2': { elo: STARTING_ELO, matchesPlayed: 0, rank: null },
      },
    });
  });

  it('5 dk dolunca önce defer eder, sonra osu!dan yenileyip kaydeder', async () => {
    clock += PROFILE_CACHE_TTL_MS;
    const order = [];
    osuApi.getUser.mockImplementationOnce(async (id) => {
      order.push(`getUser:${id}`);
      return {
        osuUserId: player.osuUserId,
        username: 'yeniAd',
        countryCode: 'DE',
        rank: 42,
        pp: 1,
        avatarUrl: null,
      };
    });
    const view = await get({ beforeFetch: async () => order.push('defer') });

    expect(order).toEqual(['defer', `getUser:${player.osuUserId}`]);
    expect(view).toMatchObject({
      username: 'yeniAd',
      countryCode: 'DE',
      osuRank: 42,
      stale: false,
    });
    expect(t.repos.players.findById(player.id).osuUsername).toBe('yeniAd');
  });

  it('osu! yanıt vermezse kayıtlı bilgileri "güncel değil" işaretiyle döndürür', async () => {
    clock += PROFILE_CACHE_TTL_MS;
    osuApi.getUser.mockRejectedValue(new OsuApiError('unavailable', 'x'));
    const view = await get();
    expect(view).toMatchObject({ username: 'oyuncu1', stale: true });
  });

  it('beklenmeyen hatayı iletir', async () => {
    clock += PROFILE_CACHE_TTL_MS;
    osuApi.getUser.mockRejectedValue(new Error('hata'));
    await expect(get()).rejects.toThrow('hata');
  });

  it('hesap bağlı değilse kendisine /hesap bagla, başkası için bilgi verir', async () => {
    const self = await get({ discordId: '399999999999999999' }).catch((e) => e);
    expect(self).toBeInstanceOf(UserError);
    expect(self.next).toContain('/hesap bagla');

    const other = await get({ discordId: '399999999999999999', isSelf: false }).catch((e) => e);
    expect(other.what).toContain('Bu kullanıcı');
    expect(osuApi.getUser).not.toHaveBeenCalled();
  });

  it('ELO yalnızca istenen sunucuya göre gelir', async () => {
    t.db
      .prepare(
        `INSERT INTO player_ratings (guild_id, mode, player_id, elo, matches_played, wins, losses)
         VALUES ('222222222222222222', '1v1', ?, 1300, 3, 3, 0)`,
      )
      .run(player.id);
    expect((await get()).ratings['1v1'].elo).toBe(STARTING_ELO);
    const other = await get({ guildId: '222222222222222222' });
    expect(other.ratings['1v1']).toMatchObject({ elo: 1300, wins: 3, rank: 1 });
    expect(other.ratings['2v2']).toMatchObject({ elo: STARTING_ELO, matchesPlayed: 0 });
  });
});
