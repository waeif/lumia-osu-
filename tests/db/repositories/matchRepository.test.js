import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, GUILD_A, GUILD_B } from '../../helpers/db.js';
import { finishMatch, seedBracket } from '../../helpers/fixtures.js';

let t, matches, bracket;
beforeEach(() => {
  t = createTestDb();
  matches = t.repos.matches;
  bracket = seedBracket(t, GUILD_A);
});
afterEach(() => t.close());

describe('matchRepository.findById / listByTournament', () => {
  it('maçı oyuncu ve turnuva bilgileriyle döndürür', () => {
    const { m1, final } = bracket.matches;
    const { p1, p2 } = bracket.players;
    expect(matches.findById(GUILD_A, m1)).toMatchObject({
      id: m1,
      tournamentId: bracket.tournamentId,
      tournamentName: 'Kupa 0',
      bestOf: 3,
      round: 1,
      position: 1,
      player1Id: p1.id,
      player1DiscordId: p1.discordId,
      player1Name: 'oyuncu1',
      player2Id: p2.id,
      player2Name: 'oyuncu2',
      status: 'bekliyor',
      nextMatchId: final,
      nextSlot: 1,
    });
  });

  it('oyuncuları henüz belli olmayan maçta oyuncu alanları boştur', () => {
    expect(matches.findById(GUILD_A, bracket.matches.final)).toMatchObject({
      player1Id: null,
      player1Name: null,
      player2Id: null,
    });
  });

  it('başka sunucunun maçını göstermez', () => {
    expect(matches.findById(GUILD_B, bracket.matches.m1)).toBeUndefined();
    expect(matches.listByTournament(GUILD_B, bracket.tournamentId)).toEqual([]);
  });

  it('ağacı tur ve sıra düzeninde, istenirse tek tur olarak döndürür', () => {
    const { m1, m2, final } = bracket.matches;
    expect(matches.listByTournament(GUILD_A, bracket.tournamentId).map((m) => m.id)).toEqual([
      m1,
      m2,
      final,
    ]);
    expect(matches.listByTournament(GUILD_A, bracket.tournamentId, 2).map((m) => m.id)).toEqual([
      final,
    ]);
  });
});

describe('matchRepository.listForAutocomplete', () => {
  it('oyuncuya yalnızca kendi maçlarını, organizatöre hepsini gösterir', () => {
    const { m1, m2 } = bracket.matches;
    const { p1 } = bracket.players;
    expect(matches.listForAutocomplete(GUILD_A, ['bekliyor'], p1.id).map((m) => m.id)).toEqual([
      m1,
    ]);
    // Final listelenmez: oyuncuları henüz belli değil
    expect(matches.listForAutocomplete(GUILD_A, ['bekliyor']).map((m) => m.id)).toEqual([m1, m2]);
    expect(matches.listForAutocomplete(GUILD_A, ['bildirildi'])).toEqual([]);
    expect(matches.listForAutocomplete(GUILD_B, ['bekliyor'])).toEqual([]);
  });
});

describe('matchRepository.transitionStatus', () => {
  it('koşullu geçiş yapar; ikinci deneme başarısız olur', () => {
    const { m1 } = bracket.matches;
    expect(matches.transitionStatus(GUILD_A, m1, ['bekliyor'], 'bildirildi')).toBe(true);
    expect(matches.transitionStatus(GUILD_A, m1, ['bekliyor'], 'bildirildi')).toBe(false);
    expect(matches.transitionStatus(GUILD_A, m1, ['bildirildi'], 'itiraz')).toBe(true);
    expect(matches.findById(GUILD_A, m1).status).toBe('itiraz');
  });

  it('başka sunucudan geçiş yapılamaz', () => {
    expect(matches.transitionStatus(GUILD_B, bracket.matches.m1, ['bekliyor'], 'bildirildi')).toBe(
      false,
    );
  });

  it('sonuç durumlarını reddeder (onaylama transactions.js ile yapılır)', () => {
    expect(() =>
      matches.transitionStatus(GUILD_A, bracket.matches.m1, ['bekliyor'], 'onaylandi'),
    ).toThrow(/transitionStatus/);
  });
});

describe('matchRepository.historyPage', () => {
  it('oyuncunun kesinleşmiş maçlarını rakip, skor ve ELO değişimiyle gösterir', () => {
    const { m1, m2, final } = bracket.matches;
    const { p1, p2, p3 } = bracket.players;
    finishMatch(t, m1, p1.id, 2, 1, '2026-12-16T10:00:00.000Z');
    finishMatch(t, m2, p3.id, 2, 0, '2026-12-16T10:30:00.000Z');
    t.db
      .prepare(
        `INSERT INTO rating_history (guild_id, mode, player_id, match_id, elo_before, elo_after, delta, reason)
         VALUES (?, '1v1', ?, ?, 1000, 1016, 16, 'mac')`,
      )
      .run(GUILD_A, p1.id, m1);
    t.db
      .prepare('UPDATE matches SET player1_id = ?, player2_id = ? WHERE id = ?')
      .run(p1.id, p3.id, final);
    finishMatch(t, final, p3.id, 0, 2, '2026-12-16T11:00:00.000Z');

    const history = matches.historyPage(GUILD_A, p1.id);
    expect(history.total).toBe(2);
    expect(history.items).toEqual([
      expect.objectContaining({
        matchId: final,
        opponentId: p3.id,
        opponentName: 'oyuncu3',
        won: false,
        ownScore: 0,
        opponentScore: 2,
        eloChange: null,
      }),
      expect.objectContaining({
        matchId: m1,
        tournamentName: 'Kupa 0',
        round: 1,
        opponentId: p2.id,
        won: true,
        ownScore: 2,
        opponentScore: 1,
        eloChange: 16,
      }),
    ]);

    // Rakip tarafından bakınca skorlar ters
    expect(matches.historyPage(GUILD_A, p2.id).items[0]).toMatchObject({
      won: false,
      ownScore: 1,
      opponentScore: 2,
    });
  });

  it('oynanmamış maçları ve başka sunucuyu göstermez', () => {
    const { p1 } = bracket.players;
    expect(matches.historyPage(GUILD_A, p1.id)).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
    });
    finishMatch(t, bracket.matches.m1, p1.id, 2, 0, '2026-12-16T10:00:00.000Z');
    expect(matches.historyPage(GUILD_B, p1.id).total).toBe(0);
  });
});
