import { describe, expect, it } from 'vitest';
import {
  expectedScore,
  formatDelta,
  newRating,
  rate1v1,
  rateTeams,
} from '../../src/services/elo.js';

const player = (playerId, elo) => ({ playerId, elo });

describe('expectedScore', () => {
  it('eşit puanda 0.5, 400 fark ~0.909', () => {
    expect(expectedScore(1000, 1000)).toBe(0.5);
    expect(expectedScore(1400, 1000)).toBeCloseTo(10 / 11, 6);
    expect(expectedScore(1000, 1400) + expectedScore(1400, 1000)).toBeCloseTo(1, 10);
  });
});

describe('newRating', () => {
  it('tam sayıya yuvarlar ve tabanın (100) altına inmez', () => {
    expect(newRating({ rating: 1000, opponentRating: 1100, score: 1 })).toBe(1026);
    expect(newRating({ rating: 105, opponentRating: 105, score: 0 })).toBe(100);
    expect(newRating({ rating: 100, opponentRating: 2000, score: 0 })).toBe(100);
  });
});

describe('rate1v1', () => {
  it('eşit puan: kazanan +20, kaybeden −20', () => {
    const { winner, loser } = rate1v1(player(1, 1000), player(2, 1000));
    expect(winner).toEqual({
      playerId: 1,
      team: 1,
      outcome: 'win',
      eloBefore: 1000,
      eloAfter: 1020,
      delta: 20,
    });
    expect(loser).toMatchObject({ playerId: 2, outcome: 'loss', eloAfter: 980, delta: -20 });
  });

  it.each([
    // [fark, favori kazanırsa, zayıf kazanırsa]
    [50, 17, 23],
    [100, 14, 26],
    [200, 10, 30],
    [300, 6, 34],
  ])('%i fark: favori kazanırsa ±%i, zayıf kazanırsa ±%i', (gap, favorite, underdog) => {
    const strong = player(1, 1450 + gap);
    const weak = player(2, 1450);
    const expected = rate1v1(strong, weak);
    expect([expected.winner.delta, expected.loser.delta]).toEqual([favorite, -favorite]);
    const upset = rate1v1(weak, strong);
    expect([upset.winner.delta, upset.loser.delta]).toEqual([underdog, -underdog]);
  });
});

describe('rateTeams (2v2)', () => {
  it('rakip puanı karşı takımın ortalaması, her oyuncu kendi puanıyla', () => {
    const results = rateTeams({
      teams: [
        [player(1, 1200), player(2, 800)], // ort. 1000
        [player(3, 1000), player(4, 1000)], // ort. 1000
      ],
      winnerTeam: 1,
    });
    const byId = Object.fromEntries(results.map((r) => [r.playerId, r]));
    // 1200 vs 1000: E ≈ 0.76 → +10; 800 vs 1000: E ≈ 0.24 → +30
    expect(byId[1]).toMatchObject({ team: 1, outcome: 'win', eloAfter: 1210, delta: 10 });
    expect(byId[2]).toMatchObject({ team: 1, outcome: 'win', eloAfter: 830, delta: 30 });
    // 1000 vs ort. 1000 → −20
    expect(byId[3]).toMatchObject({ team: 2, outcome: 'loss', eloAfter: 980 });
    expect(byId[4]).toMatchObject({ team: 2, outcome: 'loss', delta: -20 });
    expect(results.map((r) => r.playerId)).toEqual([1, 2, 3, 4]);
  });

  it('kazanan takım 2 olabilir', () => {
    const results = rateTeams({
      teams: [[player(1, 1000)], [player(2, 1000)]],
      winnerTeam: 2,
    });
    expect(results.map((r) => r.delta)).toEqual([-20, 20]);
  });

  it('geçersiz girdiyi reddeder', () => {
    expect(() => rateTeams({ teams: [[player(1, 1000)], []], winnerTeam: 1 })).toThrow();
    expect(() =>
      rateTeams({ teams: [[player(1, 1000)], [player(2, 1000)]], winnerTeam: 3 }),
    ).toThrow();
  });
});

describe('formatDelta', () => {
  it('işaretli değişim ve yeni puan', () => {
    expect(formatDelta(16, 1016)).toBe('+16 → 1016');
    expect(formatDelta(-16, 984)).toBe('−16 → 984');
    expect(formatDelta(0, 100)).toBe('±0 → 100');
  });
});
