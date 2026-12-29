import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import { createQueueService, SCAN_INTERVAL_MS } from '../../src/services/queueService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';

const silent = { info() {}, warn() {}, error() {} };

let t, repos, clock, onMatch, queue, players;
beforeEach(() => {
  t = createTestDb();
  repos = t.repos;
  clock = 1_000_000;
  onMatch = vi.fn();
  queue = createQueueService({ repos, onMatch, now: () => clock, logger: silent });
  players = [1, 2, 3, 4, 5].map((n) => linkedPlayer(t, n));
});
afterEach(() => {
  queue.stop();
  t.close();
});

const join = (p, mode = '1v1', guildId = GUILD_A) =>
  queue.join({ guildId, discordId: p.discordId, mode, channelId: '300000000000000001' });
const rankedCount = () => t.db.prepare('SELECT COUNT(*) AS n FROM ranked_matches').get().n;

describe('queueService.join / leave / status', () => {
  it('kuyruğa girer: aralık 100, bekleyen sayısı', () => {
    expect(join(players[0])).toMatchObject({ range: 100, waitingCount: 1, waitedMs: 0 });
    expect(join(players[1])).toMatchObject({ waitingCount: 2 });
    expect(queue.counts(GUILD_A)).toEqual({ '1v1': 2, '2v2': 0 });
    clock += 65_000;
    expect(queue.status({ discordId: players[0].discordId })).toMatchObject({
      waitedMs: 65_000,
      range: 150,
    });
  });

  it('hesabı bağlı olmayan kişi giremez (bir sonraki adım söylenir)', () => {
    expect(() =>
      queue.join({ guildId: GUILD_A, discordId: '299999999999999999', mode: '1v1' }),
    ).toThrow(expect.objectContaining({ next: expect.stringContaining('/hesap bagla') }));
  });

  it('aynı anda iki kuyrukta (başka mod veya sunucu) olunamaz', () => {
    join(players[0]);
    expect(() => join(players[0], '2v2')).toThrow(/Zaten \*\*1v1\*\*/);
    expect(() => join(players[0], '1v1', GUILD_B)).toThrow(/Başka bir sunucuda/);
  });

  it('bitmemiş maçı olan oyuncu kuyruğa giremez', () => {
    seedRankedMatch(t, GUILD_A, '1v1', [[players[0].id], [players[1].id]]);
    expect(() => join(players[0])).toThrow(/Bitmemiş bir maçın/);
  });

  it('leave yalnızca kişinin kendi kaydını çıkarır; kuyrukta değilse yönlendirir', () => {
    join(players[0]);
    join(players[1]);
    expect(queue.leave({ discordId: players[0].discordId }).playerId).toBe(players[0].id);
    expect(queue.counts(GUILD_A)['1v1']).toBe(1);
    expect(() => queue.leave({ discordId: players[0].discordId })).toThrow(UserError);
    expect(queue.status({ discordId: players[0].discordId })).toBeNull();
  });
});

describe('queueService.scan', () => {
  it('kabul kriteri: iki yakın oyuncu eşleşir, kayıt yazılır, kuyruktan çıkar, duyuru çağrılır', async () => {
    join(players[0]);
    clock += 1000;
    join(players[1]);
    const events = await queue.scan();
    expect(events).toHaveLength(1);
    const match = repos.rankedMatches.findById(GUILD_A, events[0].matchId);
    expect(match).toMatchObject({ mode: '1v1', status: 'lobi_bekliyor' });
    expect(match.players.map((p) => [p.playerId, p.team])).toEqual([
      [players[0].id, 1],
      [players[1].id, 2],
    ]);
    expect(queue.counts(GUILD_A)['1v1']).toBe(0);
    expect(onMatch).toHaveBeenCalledWith(
      expect.objectContaining({ guildId: GUILD_A, mode: '1v1', matchId: events[0].matchId }),
    );
    // Maçtaki oyuncu tekrar kuyruğa giremez.
    expect(() => join(players[0])).toThrow(/Bitmemiş/);
  });

  it('eşleşme yoksa veritabanına yazmaz', async () => {
    join(players[0]);
    expect(await queue.scan()).toEqual([]);
    expect(rankedCount()).toBe(0);
    expect(onMatch).not.toHaveBeenCalled();
  });

  it('sunucular karışmaz', async () => {
    join(players[0], '1v1', GUILD_A);
    join(players[1], '1v1', GUILD_B);
    expect(await queue.scan()).toEqual([]);
  });

  it('2v2: dört tek oyuncudan maç kurulur', async () => {
    for (const p of players.slice(0, 4)) join(p, '2v2');
    const [event] = await queue.scan();
    const match = repos.rankedMatches.findById(GUILD_A, event.matchId);
    expect(match.mode).toBe('2v2');
    expect(match.players.filter((p) => p.team === 1)).toHaveLength(2);
    expect(queue.counts(GUILD_A)['2v2']).toBe(0);
  });

  it('ELO farkı büyükse bekler; aralık genişleyince eşleşir', async () => {
    t.db
      .prepare(
        "INSERT INTO player_ratings (guild_id, mode, player_id, elo) VALUES (?, '1v1', ?, ?)",
      )
      .run(GUILD_A, players[1].id, STARTING_ELO + 160);
    join(players[0]);
    join(players[1]);
    expect(await queue.scan()).toEqual([]);
    clock += 90_000; // aralık 175
    expect(await queue.scan()).toHaveLength(1);
  });

  it('kayıt başarısızsa (hesap arada kaldırıldı) uygun olmayan çıkarılır, diğeri bekler', async () => {
    join(players[0]);
    join(players[1]);
    repos.players.unlinkOsuAccount(players[1].id);
    expect(await queue.scan()).toEqual([]);
    expect(queue.status({ discordId: players[1].discordId })).toBeNull();
    expect(queue.status({ discordId: players[0].discordId })).not.toBeNull();
    expect(rankedCount()).toBe(0);
  });

  it('duyuru hatası taramayı bozmaz', async () => {
    onMatch.mockRejectedValueOnce(new Error('Discord kapalı'));
    join(players[0]);
    join(players[1]);
    await expect(queue.scan()).resolves.toHaveLength(1);
  });

  it(`start: ${SCAN_INTERVAL_MS / 1000} sn'de bir tarar`, async () => {
    vi.useFakeTimers();
    try {
      join(players[0]);
      join(players[1]);
      queue.start();
      await vi.advanceTimersByTimeAsync(SCAN_INTERVAL_MS);
      expect(onMatch).toHaveBeenCalledTimes(1);
      queue.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
