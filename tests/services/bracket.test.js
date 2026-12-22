import { describe, expect, it } from 'vitest';
import {
  bracketSize,
  generateBracket,
  roundName,
  seedOrder,
  seedParticipants,
} from '../../src/services/bracket.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';

/** 1..n seribaşı; oyuncu kimliği = 100 + seribaşı. */
const seeds = (n) => Array.from({ length: n }, (_, i) => ({ playerId: 101 + i, seed: i + 1 }));

describe('seedParticipants', () => {
  it("ELO yüksekten düşüğe; eşitlikte güncel rank, katılım rank'ı, katılma zamanı", () => {
    const result = seedParticipants([
      { playerId: 1, elo: 1000, osuRank: 900, osuRankAtJoin: 1, joinedAt: '2026-01-01' },
      { playerId: 2, elo: 1200, osuRank: null, osuRankAtJoin: null, joinedAt: '2026-01-05' },
      { playerId: 3, elo: 1000, osuRank: 100, osuRankAtJoin: 5, joinedAt: '2026-01-03' },
      { playerId: 4, elo: 1000, osuRank: null, osuRankAtJoin: 50, joinedAt: '2026-01-02' },
      { playerId: 5, elo: 1000, osuRank: null, osuRankAtJoin: 50, joinedAt: '2026-01-01' },
    ]);
    expect(result).toEqual([
      { playerId: 2, seed: 1 },
      { playerId: 3, seed: 2 },
      { playerId: 1, seed: 3 },
      { playerId: 5, seed: 4 },
      { playerId: 4, seed: 5 },
    ]);
  });

  it('girdiyi değiştirmez ve her seferinde aynı sırayı verir', () => {
    const input = [
      { playerId: 9, elo: 1000 },
      { playerId: 3, elo: 1000 },
    ];
    const copy = structuredClone(input);
    expect(seedParticipants(input)).toEqual(seedParticipants([...input].reverse()));
    expect(input).toEqual(copy);
  });
});

describe('bracketSize / seedOrder / roundName', () => {
  it.each([
    [2, 2],
    [3, 4],
    [5, 8],
    [8, 8],
    [13, 16],
    [16, 16],
    [17, 32],
  ])('%i katılımcı → %i yer', (n, size) => expect(bracketSize(n)).toBe(size));

  it('2 altını reddeder', () => {
    expect(() => bracketSize(1)).toThrow(RangeError);
    expect(() => bracketSize(0)).toThrow(RangeError);
  });

  it('standart yerleşim: 1 ve 2 ancak finalde karşılaşır', () => {
    expect(seedOrder(2)).toEqual([1, 2]);
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(seedOrder(16)).toEqual([1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11]);
  });

  it('her çiftin toplamı size + 1', () => {
    const order = seedOrder(32);
    for (let i = 0; i < order.length; i += 2) expect(order[i] + order[i + 1]).toBe(33);
    expect(new Set(order).size).toBe(32);
  });

  it('tur başlıkları', () => {
    expect(roundName(1, 1)).toBe('Final');
    expect(roundName(1, 2)).toBe('Yarı Final');
    expect(roundName(1, 3)).toBe('Çeyrek Final');
    expect(roundName(1, 4)).toBe('Son 16');
    expect(roundName(1, 5)).toBe('1. Tur');
    expect(roundName(5, 5)).toBe('Final');
  });
});

describe('generateBracket', () => {
  it.each([2, 3, 5, 8, 13, 16])('%i katılımcı: tutarlı ağaç, baylar en üst seribaşlarında', (n) => {
    const size = bracketSize(n);
    const rounds = Math.log2(size);
    const matches = generateBracket(seeds(n));

    expect(matches).toHaveLength(size - 1);
    for (let r = 1; r <= rounds; r++) {
      expect(matches.filter((m) => m.round === r)).toHaveLength(2 ** (rounds - r));
    }

    const first = matches.filter((m) => m.round === 1);
    const players = first.flatMap((m) => [m.player1Id, m.player2Id]).filter((id) => id !== null);
    expect(new Set(players).size).toBe(n);

    const byes = first.filter((m) => m.bye);
    expect(byes).toHaveLength(size - n);
    const byeSeeds = byes.map((m) => (m.player1Id ?? m.player2Id) - 100).sort((a, b) => a - b);
    expect(byeSeeds).toEqual(Array.from({ length: size - n }, (_, i) => i + 1));
    // İki bay karşı karşıya gelmez: her 1. tur maçında en az bir oyuncu var.
    expect(first.every((m) => m.player1Id !== null || m.player2Id !== null)).toBe(true);
    expect(matches.filter((m) => m.round > 1).every((m) => !m.player1Id && !m.player2Id)).toBe(
      true,
    );
  });

  it('8 katılımcı: 1–8, 4–5, 2–7, 3–6', () => {
    const pairs = generateBracket(seeds(8))
      .filter((m) => m.round === 1)
      .map((m) => [m.player1Id - 100, m.player2Id - 100]);
    expect(pairs).toEqual([
      [1, 8],
      [4, 5],
      [2, 7],
      [3, 6],
    ]);
  });

  it('bozuk seribaşlarını reddeder', () => {
    expect(() => generateBracket([{ playerId: 1, seed: 1 }])).toThrow(RangeError);
    expect(() =>
      generateBracket([
        { playerId: 1, seed: 1 },
        { playerId: 2, seed: 1 },
      ]),
    ).toThrow(/benzersiz/);
    expect(() =>
      generateBracket([
        { playerId: 1, seed: 1 },
        { playerId: 2, seed: 3 },
      ]),
    ).toThrow(/1..n/);
  });

  it.each([2, 3, 5, 8, 13, 16])(
    '%i katılımcı: veritabanı ağacı kabul eder; tam turnuva bir şampiyonla biter',
    (n) => {
      const t = createTestDb();
      try {
        const { repos } = t;
        const tournamentId = repos.tournaments.create(GUILD_A, {
          name: `Kupa ${n}`,
          maxParticipants: 64,
          createdBy: '300000000000000001',
        });
        const candidates = [];
        for (let i = 0; i < n; i++) {
          const p = repos.players.getOrCreate(`40000000000000${String(i).padStart(4, '0')}`);
          repos.participants.add(GUILD_A, tournamentId, p.id, 1000 + i, '2026-12-19T00:00:00.000Z');
          candidates.push({ playerId: p.id, elo: 1000, osuRankAtJoin: 1000 + i });
        }
        const seeded = seedParticipants(candidates);
        const result = repos.transactions.startTournament(GUILD_A, {
          tournamentId,
          actorId: '300000000000000001',
          seeds: seeded,
          matches: generateBracket(seeded),
        });
        expect(result.ok).toBe(true);

        // Simülasyon: her turda bekleyen maçı player1 kazanır.
        const pending = () =>
          t.db
            .prepare(
              `SELECT id, player1_id AS p1, player2_id AS p2 FROM matches
                WHERE tournament_id = ? AND status = 'bekliyor' AND player1_id IS NOT NULL
                  AND player2_id IS NOT NULL ORDER BY round, position`,
            )
            .all(tournamentId);
        let guard = 0;
        for (let open = pending(); open.length > 0; open = pending()) {
          for (const m of open) {
            const r = repos.transactions.confirmMatchResult(GUILD_A, {
              matchId: m.id,
              winnerId: m.p1,
              player1Score: 2,
              player2Score: 0,
              status: 'onaylandi',
              actorId: '300000000000000001',
            });
            expect(r.ok).toBe(true);
          }
          if (++guard > 10) throw new Error('Simülasyon bitmedi');
        }
        const final = repos.tournaments.findById(GUILD_A, tournamentId);
        expect(final.status).toBe('tamamlandi');
        // Player1 hep kazandığı için şampiyon 1. seribaşı olur.
        expect(final.championPlayerId).toBe(seeded[0].playerId);
      } finally {
        t.close();
      }
    },
  );
});
