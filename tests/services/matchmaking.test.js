import { describe, expect, it } from 'vitest';
import {
  areRecentOpponents,
  bestTeamSplit,
  findMatches,
  match1v1,
  match2v2,
  msUntilNextWidening,
  searchRange,
} from '../../src/services/matchmaking.js';

const NOW = 1_000_000;
/** @param {number} playerId @param {number} elo @param {number} [waitedMs] @param {number[]} [last] */
const entry = (playerId, elo, waitedMs = 0, last = []) => ({
  playerId,
  elo,
  joinedAt: NOW - waitedMs,
  lastOpponentIds: last,
});

describe('searchRange', () => {
  it('100 ile başlar, her 30 sn +25, en fazla 300', () => {
    expect(searchRange(0)).toBe(100);
    expect(searchRange(29_999)).toBe(100);
    expect(searchRange(30_000)).toBe(125);
    expect(searchRange(90_000)).toBe(175);
    expect(searchRange(240_000)).toBe(300);
    expect(searchRange(10 * 60_000)).toBe(300);
    expect(searchRange(-5)).toBe(100);
  });

  it('msUntilNextWidening: kalan süre; en büyük aralıkta null', () => {
    expect(msUntilNextWidening(0)).toBe(30_000);
    expect(msUntilNextWidening(45_000)).toBe(15_000);
    expect(msUntilNextWidening(240_000)).toBeNull();
  });
});

describe('match1v1', () => {
  it('kabul kriteri: ELO’ları yakın iki oyuncu eşleşir (önce gelen 1. takım)', () => {
    expect(match1v1([entry(2, 1050, 1000), entry(1, 1000, 5000)], NOW)).toEqual([
      { teams: [[1], [2]], eloGap: 50 },
    ]);
  });

  it('fark 100’ü aşarsa beklemeden eşleşmez; beklendikçe aralık genişler', () => {
    expect(match1v1([entry(1, 1000), entry(2, 1150)], NOW)).toEqual([]);
    // Uzun bekleyenin aralığı geçerli: 60 sn → 150
    expect(match1v1([entry(1, 1000, 60_000), entry(2, 1150)], NOW)).toHaveLength(1);
    // 300'ün üstü hiçbir zaman
    expect(match1v1([entry(1, 1000, 3_600_000), entry(2, 1301)], NOW)).toEqual([]);
  });

  it('en yakın rakiple eşleştirir ve bir oyuncuyu iki maça koymaz', () => {
    const result = match1v1(
      [entry(1, 1000), entry(2, 1010), entry(3, 1090), entry(4, 1095), entry(5, 2000)],
      NOW,
    );
    expect(result.map((m) => m.teams.flat().sort()).sort((x, y) => x[0] - y[0])).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it('en uzun bekleyen önce eşleşir', () => {
    // 2 hem 1'e hem 3'e yakın; 3 uzun süredir bekliyor → 2–3 eşleşir.
    const result = match1v1([entry(1, 1000), entry(2, 1050), entry(3, 1100, 90_000)], NOW);
    expect(result).toEqual([{ teams: [[3], [2]], eloGap: 50 }]);
  });

  it('son maçtaki rakiple hemen tekrar eşleşmez, bir sonraki komşuya geçer', () => {
    const result = match1v1([entry(1, 1000, 0, [2]), entry(2, 1001, 0, [1]), entry(3, 1050)], NOW);
    expect(result).toHaveLength(1);
    expect(result[0].teams.flat()).toContain(3);
    expect(match1v1([entry(1, 1000, 0, [2]), entry(2, 1001)], NOW)).toEqual([]);
  });

  it('boş ve tek kişilik kuyruk', () => {
    expect(match1v1([], NOW)).toEqual([]);
    expect(match1v1([entry(1, 1000)], NOW)).toEqual([]);
  });

  it('büyük kuyrukta hızlı (O(n log n))', () => {
    const many = Array.from({ length: 5000 }, (_, i) => entry(i + 1, 500 + ((i * 37) % 2000)));
    const started = performance.now();
    const result = match1v1(many, NOW);
    expect(performance.now() - started).toBeLessThan(500);
    const ids = result.flatMap((m) => m.teams.flat());
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('bestTeamSplit / match2v2', () => {
  it('kabul kriteri: 4 tek oyuncudan dengeli takımlar (en güçlü + en zayıf)', () => {
    const result = match2v2(
      [entry(1, 1150, 10_000), entry(2, 1100), entry(3, 1000), entry(4, 950)],
      NOW,
    );
    expect(result).toEqual([
      {
        teams: [
          [1, 4],
          [2, 3],
        ],
        eloGap: 0,
      },
    ]);
  });

  it('takım içi fark 200’ü aşan bölünmeyi seçmez', () => {
    // a+d (300) ve a+c / b+d (250) geçersiz; yalnızca a+b / c+d geçerli, ortalama farkı 250.
    const four = [entry(1, 1000), entry(2, 1050), entry(3, 1250), entry(4, 1300)];
    expect(bestTeamSplit(four, 200)).toBeNull();
    const split = bestTeamSplit(four, 300);
    expect(split.teams.map((t) => t.map((e) => e.playerId))).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(split.gap).toBe(250);
  });

  it('4 kişiden az kuyrukta eşleşme yok; 8 kişide iki maç', () => {
    expect(match2v2([entry(1, 1000), entry(2, 1000), entry(3, 1000)], NOW)).toEqual([]);
    const eight = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => entry(id, 900 + id * 20));
    const result = match2v2(eight, NOW);
    expect(result).toHaveLength(2);
    expect(new Set(result.flatMap((m) => m.teams.flat())).size).toBe(8);
  });

  it('az önce karşılaşan iki oyuncu karşı takımlara konmaz', () => {
    // Dengeli bölünme 1+4 / 2+3 olurdu; 1 ile 2 karşılaşmış → 1+2 aynı takıma alınır.
    const four = [entry(1, 1000, 0, [2]), entry(2, 1010), entry(3, 1020), entry(4, 1030)];
    const split = bestTeamSplit(four, 100);
    expect(split.teams.map((t) => t.map((e) => e.playerId).sort())).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });
});

describe('yardımcılar', () => {
  it('areRecentOpponents iki yönden bakar', () => {
    expect(areRecentOpponents(entry(1, 0, 0, [2]), entry(2, 0))).toBe(true);
    expect(areRecentOpponents(entry(1, 0), entry(2, 0, 0, [1]))).toBe(true);
    expect(areRecentOpponents(entry(1, 0), entry(2, 0))).toBe(false);
  });

  it('findMatches moda göre yönlendirir', () => {
    expect(findMatches('1v1', [entry(1, 1000), entry(2, 1000)], NOW)).toHaveLength(1);
    expect(findMatches('2v2', [entry(1, 1000), entry(2, 1000)], NOW)).toEqual([]);
    expect(() => findMatches('3v3', [], NOW)).toThrow(/Geçersiz mod/);
  });
});
