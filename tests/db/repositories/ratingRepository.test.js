import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STARTING_ELO } from '../../../src/db/repositories/ratingRepository.js';
import { createTestDb, GUILD_A, GUILD_B } from '../../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../../helpers/fixtures.js';

const T1 = '2026-12-16T10:00:00.000Z';
const T2 = '2026-12-16T11:00:00.000Z';

let t, ratings, p1, p2, p3, p4, m1;
beforeEach(() => {
  t = createTestDb();
  ratings = t.repos.ratings;
  [p1, p2, p3, p4] = [1, 2, 3, 4].map((n) => linkedPlayer(t, n));
  m1 = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
});
afterEach(() => t.close());

/** @param {object} overrides */
const change = (overrides) => ({
  mode: '1v1',
  rankedMatchId: m1,
  eloBefore: STARTING_ELO,
  reason: 'mac',
  ...overrides,
});

/** m1 sonucu: p1 kazandı (+16), p2 kaybetti (−16). */
function applyM1(now = T1) {
  ratings.applyChange(
    GUILD_A,
    change({ playerId: p1.id, eloAfter: STARTING_ELO + 16, outcome: 'win' }),
    now,
  );
  ratings.applyChange(
    GUILD_A,
    change({ playerId: p2.id, eloAfter: STARTING_ELO - 16, outcome: 'loss' }),
    now,
  );
}

describe('ratingRepository.getOrDefault', () => {
  it('kaydı olmayan oyuncu için başlangıç değerleri', () => {
    expect(ratings.getOrDefault(GUILD_A, p1.id)).toEqual({
      elo: STARTING_ELO,
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      rank: null,
    });
  });

  it('maç sonrası güncel ELO, sayaçlar ve sıralamadaki yer', () => {
    applyM1();
    expect(ratings.getOrDefault(GUILD_A, p1.id, '1v1')).toEqual({
      elo: STARTING_ELO + 16,
      matchesPlayed: 1,
      wins: 1,
      losses: 0,
      rank: 1,
    });
    expect(ratings.getOrDefault(GUILD_A, p2.id)).toMatchObject({
      elo: STARTING_ELO - 16,
      losses: 1,
      rank: 2,
    });
  });

  it('ELO sunucuya ve moda özeldir', () => {
    applyM1();
    expect(ratings.getOrDefault(GUILD_B, p1.id).elo).toBe(STARTING_ELO);
    expect(ratings.getOrDefault(GUILD_A, p1.id, '2v2')).toMatchObject({
      elo: STARTING_ELO,
      rank: null,
    });
  });

  it('geçersiz modu reddeder', () => {
    expect(() => ratings.getOrDefault(GUILD_A, p1.id, '3v3')).toThrow(/Geçersiz mod/);
  });

  it('current: K seçimi için ELO ve maç sayısı', () => {
    expect(ratings.current(GUILD_A, p1.id, '1v1')).toEqual({ elo: STARTING_ELO, matchesPlayed: 0 });
    applyM1();
    expect(ratings.current(GUILD_A, p1.id, '1v1')).toEqual({
      elo: STARTING_ELO + 16,
      matchesPlayed: 1,
    });
  });
});

describe('ratingRepository.applyChange', () => {
  it('geçmişe mod ve eşleştirme maçıyla satır ekler', () => {
    applyM1();
    const history = ratings.historyPage(GUILD_A, p1.id, '1v1');
    expect(history.total).toBe(1);
    expect(history.items[0]).toMatchObject({
      mode: '1v1',
      rankedMatchId: m1,
      matchId: null,
      eloBefore: STARTING_ELO,
      eloAfter: STARTING_ELO + 16,
      delta: 16,
      reason: 'mac',
      createdAt: T1,
    });
    expect(ratings.historyPage(GUILD_A, p1.id, '2v2').total).toBe(0);
  });

  it('düzeltme: geri alma sayaçları düşürür, yeni sonuç ekler', () => {
    applyM1();
    ratings.applyChange(
      GUILD_A,
      change({
        playerId: p1.id,
        eloBefore: STARTING_ELO + 16,
        eloAfter: STARTING_ELO,
        reason: 'duzeltme_geri_al',
        outcome: 'win',
      }),
      T2,
    );
    expect(ratings.getOrDefault(GUILD_A, p1.id)).toMatchObject({
      elo: STARTING_ELO,
      matchesPlayed: 0,
      wins: 0,
    });
    ratings.applyChange(
      GUILD_A,
      change({ playerId: p1.id, eloAfter: STARTING_ELO - 16, reason: 'duzeltme', outcome: 'loss' }),
      T2,
    );
    expect(ratings.getOrDefault(GUILD_A, p1.id)).toMatchObject({
      elo: STARTING_ELO - 16,
      matchesPlayed: 1,
      wins: 0,
      losses: 1,
    });
    expect(ratings.historyPage(GUILD_A, p1.id, '1v1').items.map((h) => h.reason)).toEqual([
      'duzeltme',
      'duzeltme_geri_al',
      'mac',
    ]);
  });

  it('eloBefore güncel değerle uyuşmazsa hiçbir şey yazmaz', () => {
    applyM1();
    expect(() =>
      ratings.applyChange(
        GUILD_A,
        change({ playerId: p1.id, eloAfter: STARTING_ELO + 20, outcome: 'win' }),
      ),
    ).toThrow(/uyuşmazlığı/);
    expect(ratings.getOrDefault(GUILD_A, p1.id).elo).toBe(STARTING_ELO + 16);
    expect(ratings.historyPage(GUILD_A, p1.id, '1v1').total).toBe(1);
  });

  it('ELO tabanın (100) altına yazılamaz', () => {
    expect(() =>
      ratings.applyChange(GUILD_A, change({ playerId: p1.id, eloAfter: 99, outcome: 'loss' })),
    ).toThrow(/CHECK/);
  });

  it('değişim tam olarak bir maça bağlı olmalı', () => {
    expect(() =>
      ratings.applyChange(
        GUILD_A,
        change({
          playerId: p1.id,
          rankedMatchId: undefined,
          eloAfter: STARTING_ELO + 16,
          outcome: 'win',
        }),
      ),
    ).toThrow(/tam olarak bir maça/);
  });
});

describe('ratingRepository.leaderboardPage', () => {
  it('maç oynamış oyuncuları moddaki ELO sırasıyla, sıra numarasıyla döndürür', () => {
    applyM1();
    const board = ratings.leaderboardPage(GUILD_A, '1v1');
    expect(board.total).toBe(2);
    expect(board.items).toEqual([
      expect.objectContaining({
        rank: 1,
        playerId: p1.id,
        osuUsername: 'oyuncu1',
        elo: STARTING_ELO + 16,
      }),
      expect.objectContaining({ rank: 2, playerId: p2.id, elo: STARTING_ELO - 16, losses: 1 }),
    ]);
    expect(ratings.leaderboardPage(GUILD_B, '1v1').total).toBe(0);
    expect(ratings.leaderboardPage(GUILD_A, '2v2').total).toBe(0);
  });

  it('eşit ELO’da sıra numarası /profil ile aynıdır', () => {
    const m2 = seedRankedMatch(t, GUILD_A, '1v1', [[p3.id], [p4.id]]);
    const apply = (playerId, rankedMatchId, eloAfter, outcome) =>
      ratings.applyChange(GUILD_A, change({ playerId, rankedMatchId, eloAfter, outcome }));
    apply(p1.id, m1, STARTING_ELO + 16, 'win');
    apply(p2.id, m1, STARTING_ELO - 16, 'loss');
    apply(p3.id, m2, STARTING_ELO + 16, 'win');
    apply(p4.id, m2, STARTING_ELO - 16, 'loss');

    const board = ratings.leaderboardPage(GUILD_A, '1v1', { page: 1, pageSize: 2 });
    expect(board.items.map((r) => r.rank)).toEqual([1, 2]);
    for (const row of [
      ...board.items,
      ...ratings.leaderboardPage(GUILD_A, '1v1', { page: 2, pageSize: 2 }).items,
    ]) {
      expect(ratings.getOrDefault(GUILD_A, row.playerId, '1v1').rank).toBe(row.rank);
    }
  });
});
