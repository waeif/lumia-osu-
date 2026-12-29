import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import { createRankedMatchService } from '../../src/services/rankedMatchService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');

let t, repos, service, p1, p2, p3, p4, offset;
/** Saati ileri alır (ms). */
const clock = (ms) => {
  offset += ms;
};
beforeEach(() => {
  t = createTestDb();
  repos = t.repos;
  offset = 0;
  service = createRankedMatchService({ repos, now: () => NOW + offset });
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
  it('kabul kriteri: eşit puanlı oyuncular — kazanan +20, kaybeden −20 (maç sayısından bağımsız)', () => {
    setVeteran(p1.id, '1v1', STARTING_ELO);
    setVeteran(p2.id, '1v1', STARTING_ELO);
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
      [p1.id, -20],
      [p2.id, 20],
    ]);
    expect(repos.ratings.getOrDefault(GUILD_A, p2.id, '1v1')).toMatchObject({
      elo: STARTING_ELO + 20,
      wins: 11,
    });
    expect(repos.ratings.getOrDefault(GUILD_A, p1.id, '1v1')).toMatchObject({
      elo: STARTING_ELO - 20,
      losses: 1,
    });
    // Geçmiş aynı işlemde yazıldı; denetim kaydında ELO değişimi var.
    expect(repos.ratings.historyPage(GUILD_A, p2.id, '1v1').items[0]).toMatchObject({
      rankedMatchId: id,
      delta: 20,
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
      expect(repos.ratings.getOrDefault(GUILD_A, p.id, '2v2').elo).toBe(STARTING_ELO + 20);
    }
    for (const p of [p3, p4]) {
      expect(repos.ratings.getOrDefault(GUILD_A, p.id, '2v2').elo).toBe(STARTING_ELO - 20);
    }
    expect(repos.ratings.getOrDefault(GUILD_A, p1.id, '1v1').matchesPlayed).toBe(0);
  });

  it('bitmiş maç ikinci kez sonuçlanamaz; ELO bir kez değişir', () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    const input = { guildId: GUILD_A, matchId: id, team1Score: 2, team2Score: 1, actorId: 'x' };
    service.complete(input);
    expect(() => service.complete(input)).toThrow(UserError);
    expect(repos.ratings.getOrDefault(GUILD_A, p1.id, '1v1').elo).toBe(STARTING_ELO + 20);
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
        ratingChanges: [
          change(p1.id, STARTING_ELO, STARTING_ELO + 20, 'win'),
          change(p2.id, 1234, 1200, 'loss'),
        ],
      }),
    ).toThrow(/uyuşmazlığı/);
    expect(repos.rankedMatches.findById(GUILD_A, id).status).toBe('lobi_bekliyor');
    expect(repos.ratings.getOrDefault(GUILD_A, p1.id).elo).toBe(STARTING_ELO);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM rating_history').get().n).toBe(0);
  });

  it('eksik oyuncu veya yanlış sonuçlu ELO değişimini reddeder', () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    const base = { matchId: id, winnerTeam: 1, team1Score: 2, team2Score: 0, actorId: 'x' };
    const c = (playerId, outcome) => ({
      playerId,
      mode: '1v1',
      rankedMatchId: id,
      eloBefore: STARTING_ELO,
      eloAfter: STARTING_ELO,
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

describe('parseScore', () => {
  it('kendi–rakip biçimlerini çözer', async () => {
    const { parseScore } = await import('../../src/services/rankedMatchService.js');
    expect(parseScore('3-1')).toEqual({ own: 3, opponent: 1 });
    expect(parseScore(' 1 : 3 ')).toEqual({ own: 1, opponent: 3 });
    expect(parseScore('2–0')).toEqual({ own: 2, opponent: 0 });
    expect(() => parseScore('3')).toThrow(/biçimi/);
    expect(() => parseScore('2-2')).toThrow(/berabere/);
    expect(() => parseScore('21-0')).toThrow(/en fazla/);
    expect(() => parseScore('-1-3')).toThrow(UserError);
  });
});

describe('geçici sonuç yolu: report / confirm / dispute', () => {
  let id;
  beforeEach(() => {
    id = seedRankedMatch(t, GUILD_A, '2v2', [
      [p1.id, p2.id],
      [p3.id, p4.id],
    ]);
  });
  const report = (p, own, opponent) =>
    service.report({ guildId: GUILD_A, discordId: p.discordId, own, opponent });

  it('2. takımdan bildirim skoru takım sırasına çevirir; bekleyen bildirim yazılır', () => {
    const outcome = report(p3, 3, 1);
    expect(outcome.kind).toBe('reported');
    expect(outcome.match).toMatchObject({
      reportedBy: p3.discordId,
      reportedTeam: 2,
      reportedTeam1Score: 1,
      reportedTeam2Score: 3,
      status: 'lobi_bekliyor',
    });
    expect(outcome.key).toMatch(new RegExp(`^${id}-[0-9a-z]+$`));
    expect(repos.ratings.getOrDefault(GUILD_A, p3.id, '2v2').elo).toBe(STARTING_ELO);
  });

  it('kabul kriteri yolu: rakip onaylayınca ELO güncellenir', () => {
    const { key } = report(p1, 2, 0);
    const { match, results } = service.confirm({ guildId: GUILD_A, key, discordId: p4.discordId });
    expect(match).toMatchObject({ status: 'tamamlandi', winnerTeam: 1, confirmedBy: p4.discordId });
    expect(match.reportedBy).toBeNull();
    expect(results.find((r) => r.playerId === p1.id).delta).toBe(20);
    expect(repos.ratings.getOrDefault(GUILD_A, p4.id, '2v2').elo).toBe(STARTING_ELO - 20);
  });

  it('kendi takımı onaylayamaz, maçta olmayan onaylayamaz', () => {
    const { key } = report(p1, 2, 0);
    expect(() => service.confirm({ guildId: GUILD_A, key, discordId: p2.discordId })).toThrow(
      /rakip takımın onayı/,
    );
    const outsider = linkedPlayer(t, 9);
    expect(() => service.confirm({ guildId: GUILD_A, key, discordId: outsider.discordId })).toThrow(
      /oynamadığın/,
    );
    expect(repos.rankedMatches.findById(GUILD_A, id).status).toBe('lobi_bekliyor');
  });

  it('itiraz bildirimi sıfırlar; eski butonun anahtarı yeni bildirimi onaylayamaz', () => {
    const first = report(p1, 2, 0);
    service.dispute({ guildId: GUILD_A, key: first.key, discordId: p3.discordId });
    expect(repos.rankedMatches.findById(GUILD_A, id).reportedBy).toBeNull();
    clock(1000);
    const second = report(p1, 2, 1);
    expect(second.key).not.toBe(first.key);
    expect(() =>
      service.confirm({ guildId: GUILD_A, key: first.key, discordId: p3.discordId }),
    ).toThrow(/artık geçerli değil/);
    const audit = t.db
      .prepare("SELECT action FROM audit_log WHERE target_type = 'ranked_match' ORDER BY id")
      .all()
      .map((r) => r.action);
    expect(audit).toEqual([
      'eslesme_olustur',
      'eslesme_bildir',
      'eslesme_itiraz',
      'eslesme_bildir',
    ]);
  });

  it('aynı takım iki kez bildiremez; rakip aynı skoru bildirirse sonuç kesinleşir', () => {
    report(p1, 2, 0);
    expect(() => report(p2, 2, 0)).toThrow(/zaten bildirildi/);
    expect(() => report(p3, 2, 0)).toThrow(/farklı bir sonuç/);
    const outcome = report(p3, 0, 2);
    expect(outcome.kind).toBe('completed');
    expect(outcome.match.winnerTeam).toBe(1);
  });

  it('maçı olmayan oyuncu bildiremez; bitmiş maçın butonu bilgilendirir', () => {
    const outsider = linkedPlayer(t, 9);
    expect(() => report(outsider, 1, 0)).toThrow(/bildirilecek bir maçın yok/);
    const { key } = report(p1, 2, 0);
    service.confirm({ guildId: GUILD_A, key, discordId: p3.discordId });
    expect(() => service.confirm({ guildId: GUILD_A, key, discordId: p3.discordId })).toThrow(
      /zaten sonuçlandı/,
    );
    expect(() =>
      service.dispute({ guildId: GUILD_A, key: 'bozuk', discordId: p3.discordId }),
    ).toThrow(/artık geçerli değil/);
  });
});
