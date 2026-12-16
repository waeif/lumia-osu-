import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STARTING_ELO } from '../../../src/db/repositories/ratingRepository.js';
import { createTestDb, GUILD_A, GUILD_B } from '../../helpers/db.js';
import { seedBracket } from '../../helpers/fixtures.js';

const T1 = '2026-12-16T10:00:00.000Z';
const T2 = '2026-12-16T11:00:00.000Z';

let t, ratings, bracket;
beforeEach(() => {
  t = createTestDb();
  ratings = t.repos.ratings;
  bracket = seedBracket(t, GUILD_A);
});
afterEach(() => t.close());

/** m1 sonucu: p1 kazandı (+16), p2 kaybetti (−16). */
function applyM1(now = T1) {
  const { p1, p2 } = bracket.players;
  const matchId = bracket.matches.m1;
  ratings.applyChange(
    GUILD_A,
    { playerId: p1.id, matchId, eloBefore: 1000, eloAfter: 1016, reason: 'mac', outcome: 'win' },
    now,
  );
  ratings.applyChange(
    GUILD_A,
    { playerId: p2.id, matchId, eloBefore: 1000, eloAfter: 984, reason: 'mac', outcome: 'loss' },
    now,
  );
}

describe('ratingRepository.getOrDefault', () => {
  it('kaydı olmayan oyuncu için başlangıç değerleri', () => {
    expect(ratings.getOrDefault(GUILD_A, bracket.players.p1.id)).toEqual({
      elo: STARTING_ELO,
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      rank: null,
    });
  });

  it('maç sonrası güncel ELO, sayaçlar ve sıralamadaki yer', () => {
    applyM1();
    const { p1, p2 } = bracket.players;
    expect(ratings.getOrDefault(GUILD_A, p1.id)).toEqual({
      elo: 1016,
      matchesPlayed: 1,
      wins: 1,
      losses: 0,
      rank: 1,
    });
    expect(ratings.getOrDefault(GUILD_A, p2.id)).toMatchObject({ elo: 984, losses: 1, rank: 2 });
  });

  it('ELO sunucuya özeldir', () => {
    applyM1();
    expect(ratings.getOrDefault(GUILD_B, bracket.players.p1.id).elo).toBe(STARTING_ELO);
  });
});

describe('ratingRepository.applyChange', () => {
  it('geçmişe delta ile satır ekler', () => {
    applyM1();
    const history = ratings.historyPage(GUILD_A, bracket.players.p1.id);
    expect(history.total).toBe(1);
    expect(history.items[0]).toMatchObject({
      matchId: bracket.matches.m1,
      tournamentName: 'Kupa 0',
      eloBefore: 1000,
      eloAfter: 1016,
      delta: 16,
      reason: 'mac',
      createdAt: T1,
    });
  });

  it('düzeltme: geri alma sayaçları düşürür, yeni sonuç ekler', () => {
    applyM1();
    const { p1 } = bracket.players;
    const matchId = bracket.matches.m1;
    ratings.applyChange(
      GUILD_A,
      {
        playerId: p1.id,
        matchId,
        eloBefore: 1016,
        eloAfter: 1000,
        reason: 'duzeltme_geri_al',
        outcome: 'win',
      },
      T2,
    );
    expect(ratings.getOrDefault(GUILD_A, p1.id)).toMatchObject({
      elo: 1000,
      matchesPlayed: 0,
      wins: 0,
    });
    ratings.applyChange(
      GUILD_A,
      {
        playerId: p1.id,
        matchId,
        eloBefore: 1000,
        eloAfter: 984,
        reason: 'duzeltme',
        outcome: 'loss',
      },
      T2,
    );
    expect(ratings.getOrDefault(GUILD_A, p1.id)).toMatchObject({
      elo: 984,
      matchesPlayed: 1,
      wins: 0,
      losses: 1,
    });
    expect(ratings.historyPage(GUILD_A, p1.id).items.map((h) => h.reason)).toEqual([
      'duzeltme',
      'duzeltme_geri_al',
      'mac',
    ]);
  });

  it('eloBefore güncel değerle uyuşmazsa hiçbir şey yazmaz', () => {
    applyM1();
    const { p1 } = bracket.players;
    expect(() =>
      ratings.applyChange(GUILD_A, {
        playerId: p1.id,
        matchId: bracket.matches.m1,
        eloBefore: 1000, // güncel değer 1016
        eloAfter: 1020,
        reason: 'mac',
        outcome: 'win',
      }),
    ).toThrow(/uyuşmazlığı/);
    expect(ratings.getOrDefault(GUILD_A, p1.id).elo).toBe(1016);
    expect(ratings.historyPage(GUILD_A, p1.id).total).toBe(1);
  });

  it('ELO tabanın (100) altına yazılamaz', () => {
    expect(() =>
      ratings.applyChange(GUILD_A, {
        playerId: bracket.players.p1.id,
        matchId: bracket.matches.m1,
        eloBefore: 1000,
        eloAfter: 99,
        reason: 'mac',
        outcome: 'loss',
      }),
    ).toThrow(/CHECK/);
  });
});

describe('ratingRepository.leaderboardPage', () => {
  it('maç oynamış oyuncuları ELO sırasıyla, sıra numarasıyla döndürür', () => {
    applyM1();
    const { p1, p2 } = bracket.players;
    const board = ratings.leaderboardPage(GUILD_A);
    expect(board.total).toBe(2);
    expect(board.items).toEqual([
      expect.objectContaining({ rank: 1, playerId: p1.id, osuUsername: 'oyuncu1', elo: 1016 }),
      expect.objectContaining({ rank: 2, playerId: p2.id, elo: 984, losses: 1 }),
    ]);
    expect(ratings.leaderboardPage(GUILD_B).total).toBe(0);
  });

  it('eşit ELO’da sıra numarası /profil ile aynıdır', () => {
    const { p1, p2, p3, p4 } = bracket.players;
    const { m1, m2 } = bracket.matches;
    const apply = (playerId, matchId, eloAfter, outcome) =>
      ratings.applyChange(GUILD_A, {
        playerId,
        matchId,
        eloBefore: 1000,
        eloAfter,
        reason: 'mac',
        outcome,
      });
    apply(p1.id, m1, 1016, 'win');
    apply(p2.id, m1, 984, 'loss');
    apply(p3.id, m2, 1016, 'win');
    apply(p4.id, m2, 984, 'loss');

    const board = ratings.leaderboardPage(GUILD_A, { page: 1, pageSize: 2 });
    expect(board.items.map((r) => r.rank)).toEqual([1, 2]);
    for (const row of [
      ...board.items,
      ...ratings.leaderboardPage(GUILD_A, { page: 2, pageSize: 2 }).items,
    ]) {
      expect(ratings.getOrDefault(GUILD_A, row.playerId).rank).toBe(row.rank);
    }
  });
});
