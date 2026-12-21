import { describe, expect, it } from 'vitest';
import {
  expectedScore,
  formatDelta,
  kFactor,
  newRating,
  rate1v1,
  rateTeams,
} from '../../src/services/elo.js';

const veteran = (playerId, elo) => ({ playerId, elo, matchesPlayed: 10 });
const rookie = (playerId, elo) => ({ playerId, elo, matchesPlayed: 0 });

describe('expectedScore', () => {
  it('eşit puanda 0.5, 400 fark ~0.909', () => {
    expect(expectedScore(1000, 1000)).toBe(0.5);
    expect(expectedScore(1400, 1000)).toBeCloseTo(10 / 11, 6);
    expect(expectedScore(1000, 1400) + expectedScore(1400, 1000)).toBeCloseTo(1, 10);
  });
});

describe('kFactor', () => {
  it('ilk 10 maçta 40, sonra 32', () => {
    expect(kFactor(0)).toBe(40);
    expect(kFactor(9)).toBe(40);
    expect(kFactor(10)).toBe(32);
    expect(kFactor(250)).toBe(32);
  });
});

describe('newRating', () => {
  it('tam sayıya yuvarlar ve tabanın (100) altına inmez', () => {
    expect(newRating({ rating: 1000, opponentRating: 1100, score: 1, k: 32 })).toBe(1020);
    expect(newRating({ rating: 105, opponentRating: 105, score: 0, k: 32 })).toBe(100);
    expect(newRating({ rating: 100, opponentRating: 2000, score: 0, k: 40 })).toBe(100);
  });
});

describe('rate1v1', () => {
  it('kabul kriteri: eşit puanlı, 10+ maçlı oyuncularda kazanan +16, kaybeden −16', () => {
    const { winner, loser } = rate1v1(veteran(1, 1000), veteran(2, 1000));
    expect(winner).toEqual({
      playerId: 1,
      team: 1,
      outcome: 'win',
      eloBefore: 1000,
      eloAfter: 1016,
      delta: 16,
    });
    expect(loser).toEqual({
      playerId: 2,
      team: 2,
      outcome: 'loss',
      eloBefore: 1000,
      eloAfter: 984,
      delta: -16,
    });
  });

  it('ilk 10 maçtaki oyuncu K = 40 ile hesaplanır (±20)', () => {
    const { winner, loser } = rate1v1(rookie(1, 1000), veteran(2, 1000));
    expect(winner.delta).toBe(20);
    expect(loser.delta).toBe(-16);
  });

  it('güçlü oyuncunun zayıfı yenmesi az, zayıfın sürprizi çok puan getirir', () => {
    expect(rate1v1(veteran(1, 1400), veteran(2, 1000)).winner.delta).toBe(3);
    expect(rate1v1(veteran(2, 1000), veteran(1, 1400)).winner.delta).toBe(29);
  });
});

describe('rateTeams (2v2)', () => {
  it('rakip puanı karşı takımın ortalaması, her oyuncu kendi puanıyla', () => {
    const results = rateTeams({
      teams: [
        [veteran(1, 1200), veteran(2, 800)], // ort. 1000
        [veteran(3, 1000), veteran(4, 1000)], // ort. 1000
      ],
      winnerTeam: 1,
    });
    const byId = Object.fromEntries(results.map((r) => [r.playerId, r]));
    // 1200 vs 1000: E ≈ 0.76 → +8; 800 vs 1000: E ≈ 0.24 → +24
    expect(byId[1]).toMatchObject({ team: 1, outcome: 'win', eloAfter: 1208, delta: 8 });
    expect(byId[2]).toMatchObject({ team: 1, outcome: 'win', eloAfter: 824, delta: 24 });
    // 1000 vs ort. 1000 → −16
    expect(byId[3]).toMatchObject({ team: 2, outcome: 'loss', eloAfter: 984 });
    expect(byId[4]).toMatchObject({ team: 2, outcome: 'loss', delta: -16 });
    expect(results.map((r) => r.playerId)).toEqual([1, 2, 3, 4]);
  });

  it('kazanan takım 2 olabilir', () => {
    const results = rateTeams({
      teams: [[veteran(1, 1000)], [veteran(2, 1000)]],
      winnerTeam: 2,
    });
    expect(results.map((r) => r.delta)).toEqual([-16, 16]);
  });

  it('geçersiz girdiyi reddeder', () => {
    expect(() => rateTeams({ teams: [[veteran(1, 1000)], []], winnerTeam: 1 })).toThrow();
    expect(() =>
      rateTeams({ teams: [[veteran(1, 1000)], [veteran(2, 1000)]], winnerTeam: 3 }),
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
