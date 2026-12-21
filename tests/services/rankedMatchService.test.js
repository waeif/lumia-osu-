import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import { createRankedMatchService } from '../../src/services/rankedMatchService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');

let t, repos, service, p1, p2, p3, p4;
beforeEach(() => {
  t = createTestDb();
  repos = t.repos;
  service = createRankedMatchService({ repos, now: () => NOW });
  [p1, p2, p3, p4] = [1, 2, 3, 4].map((n) => linkedPlayer(t, n));
});
afterEach(() => t.close());

/** Oyuncuya bu modda `n` maç oynamış gibi kayıt ekler (K = 32 için). */
const setVeteran = (playerId, mode, elo, n = 10) =>
  t.db
    .prepare(
      `INSERT INTO player_ratings (guild_id, mode, player_id, elo, matches_played, wins, losses)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
    )
    .run(GUILD_A, mode, playerId, elo, n, n);

describe('rankedMatchService.complete', () => {
  it('kabul kriteri: eşit puanlı 10+ maçlı oyuncular — kazanan +16, kaybeden −16', () => {
    setVeteran(p1.id, '1v1', 1000);
    setVeteran(p2.id, '1v1', 1000);
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    const { match, results } = service.complete({
      guildId: GUILD_A,
      matchId: id,
      team1Score: 1,
      team2Score: 3,
      actorId: p1.discordId,
    });
    expect(match).toMatchObject({
      status: 'tamamlandi',
      winnerTeam: 2,
      team1Score: 1,
      team2Score: 3,
    });
    expect(results.map((r) => [r.playerId, r.delta])).toEqual([
      [p1.id, -16],
      [p2.id, 16],
    ]);
    expect(repos.ratings.getOrDefault(GUILD_A, p2.id, '1v1')).toMatchObject({
      elo: 1016,
      wins: 11,
    });
    expect(repos.ratings.getOrDefault(GUILD_A, p1.id, '1v1')).toMatchObject({
      elo: 984,
      losses: 1,
    });
    // Geçmiş aynı işlemde yazıldı; denetim kaydında ELO değişimi var.
    expect(repos.ratings.historyPage(GUILD_A, p2.id, '1v1').items[0]).toMatchObject({
      rankedMatchId: id,
      delta: 16,
      createdAt: '2026-12-21T12:00:00.000Z',
    });
    const audit = t.db
      .prepare("SELECT details FROM audit_log WHERE action = 'eslesme_sonuc'")
      .get();
    expect(JSON.parse(audit.details)).toMatchObject({ mode: '1v1', winnerTeam: 2, score: '1-3' });
  });

  it('2v2: her oyuncu kendi puanıyla, yalnızca 2v2 ELO’su değişir', () => {
    const id = seedRankedMatch(t, GUILD_A, '2v2', [
      [p1.id, p2.id],
      [p3.id, p4.id],
    ]);
    service.complete({ guildId: GUILD_A, matchId: id, team1Score: 2, team2Score: 0, actorId: 'x' });
    for (const p of [p1, p2]) {
      expect(repos.ratings.getOrDefault(GUILD_A, p.id, '2v2').elo).toBe(1020); // K = 40
    }
    for (const p of [p3, p4]) {
      expect(repos.ratings.getOrDefault(GUILD_A, p.id, '2v2').elo).toBe(980);
    }
    expect(repos.ratings.getOrDefault(GUILD_A, p1.id, '1v1').matchesPlayed).toBe(0);
  });

  it('bitmiş maç ikinci kez sonuçlanamaz; ELO bir kez değişir', () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    const input = { guildId: GUILD_A, matchId: id, team1Score: 2, team2Score: 1, actorId: 'x' };
    service.complete(input);
    expect(() => service.complete(input)).toThrow(UserError);
    expect(repos.ratings.getOrDefault(GUILD_A, p1.id, '1v1').elo).toBe(1020);
  });

  it('beraberlik ve başka sunucunun maçı reddedilir', () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    expect(() =>
      service.complete({
        guildId: GUILD_A,
        matchId: id,
        team1Score: 1,
        team2Score: 1,
        actorId: 'x',
      }),
    ).toThrow(/berabere/);
    expect(() =>
      service.complete({
        guildId: GUILD_B,
        matchId: id,
        team1Score: 2,
        team2Score: 1,
        actorId: 'x',
      }),
    ).toThrow(/bulunamadı/);
  });
});

describe('transactions.completeRankedMatch', () => {
  it('ELO adımı başarısız olursa maç sonucu da geri alınır', () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    const change = (playerId, eloBefore, eloAfter, outcome) => ({
      playerId,
      mode: '1v1',
      rankedMatchId: id,
      eloBefore,
      eloAfter,
      reason: 'mac',
      outcome,
    });
    expect(() =>
      repos.transactions.completeRankedMatch(GUILD_A, {
        matchId: id,
        winnerTeam: 1,
        team1Score: 2,
        team2Score: 0,
        actorId: 'x',
        ratingChanges: [change(p1.id, 1000, 1020, 'win'), change(p2.id, 1234, 1200, 'loss')],
      }),
    ).toThrow(/uyuşmazlığı/);
    expect(repos.rankedMatches.findById(GUILD_A, id).status).toBe('lobi_bekliyor');
    expect(repos.ratings.getOrDefault(GUILD_A, p1.id).elo).toBe(1000);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM rating_history').get().n).toBe(0);
  });

  it('eksik oyuncu veya yanlış sonuçlu ELO değişimini reddeder', () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    const base = { matchId: id, winnerTeam: 1, team1Score: 2, team2Score: 0, actorId: 'x' };
    const c = (playerId, outcome) => ({
      playerId,
      mode: '1v1',
      rankedMatchId: id,
      eloBefore: 1000,
      eloAfter: 1000,
      reason: 'mac',
      outcome,
    });
    expect(() =>
      repos.transactions.completeRankedMatch(GUILD_A, {
        ...base,
        ratingChanges: [c(p1.id, 'win')],
      }),
    ).toThrow(/her oyuncu/);
    expect(() =>
      repos.transactions.completeRankedMatch(GUILD_A, {
        ...base,
        ratingChanges: [c(p1.id, 'loss'), c(p2.id, 'win')],
      }),
    ).toThrow(/kazanan takıma/);
    expect(() =>
      repos.transactions.completeRankedMatch(GUILD_A, {
        ...base,
        ratingChanges: [c(p1.id, 'win'), c(p3.id, 'loss')],
      }),
    ).toThrow(/maçta olmayan/);
  });
});
