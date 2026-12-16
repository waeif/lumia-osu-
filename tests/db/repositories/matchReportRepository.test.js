import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, GUILD_A, GUILD_B } from '../../helpers/db.js';
import { seedBracket } from '../../helpers/fixtures.js';

const T1 = '2026-12-16T10:00:00.000Z';
const T2 = '2026-12-16T10:05:00.000Z';

let t, reports, bracket;
beforeEach(() => {
  t = createTestDb();
  reports = t.repos.matchReports;
  bracket = seedBracket(t, GUILD_A);
});
afterEach(() => t.close());

/** p1'in m1'i 2–1 kazandığını bildirir. */
const reportP1Wins = (guildId = GUILD_A, now = T1) =>
  reports.create(
    guildId,
    {
      matchId: bracket.matches.m1,
      reporterDiscordId: bracket.players.p1.discordId,
      winnerId: bracket.players.p1.id,
      winnerScore: 2,
      loserScore: 1,
    },
    now,
  );

describe('matchReportRepository.create', () => {
  it('bildirimi beklemede olarak kaydeder', () => {
    const id = reportP1Wins();
    expect(reports.findPendingByMatch(GUILD_A, bracket.matches.m1)).toEqual({
      id,
      matchId: bracket.matches.m1,
      reporterDiscordId: bracket.players.p1.discordId,
      winnerId: bracket.players.p1.id,
      winnerScore: 2,
      loserScore: 1,
      status: 'beklemede',
      respondedBy: null,
      respondedAt: null,
      createdAt: T1,
    });
  });

  it('kazanan maçın oyuncusu değilse kaydetmez', () => {
    const id = reports.create(GUILD_A, {
      matchId: bracket.matches.m1,
      reporterDiscordId: bracket.players.p1.discordId,
      winnerId: bracket.players.p3.id,
      winnerScore: 2,
      loserScore: 0,
    });
    expect(id).toBeNull();
    expect(reports.listByMatch(GUILD_A, bracket.matches.m1)).toEqual([]);
  });

  it('başka sunucunun maçına bildirim eklenemez', () => {
    expect(reportP1Wins(GUILD_B)).toBeNull();
  });
});

describe('matchReportRepository durum ve listeler', () => {
  it('itiraz edilen bildirim hâlâ açık sayılır; kabul edilen sayılmaz', () => {
    const id = reportP1Wins();
    const { p2 } = bracket.players;
    expect(reports.setStatus(GUILD_A, id, ['beklemede'], 'itiraz', p2.discordId, T2)).toBe(true);
    expect(reports.findPendingByMatch(GUILD_A, bracket.matches.m1)).toMatchObject({
      id,
      status: 'itiraz',
      respondedBy: p2.discordId,
      respondedAt: T2,
    });

    expect(reports.setStatus(GUILD_A, id, ['beklemede', 'itiraz'], 'kabul', 'org', T2)).toBe(true);
    expect(reports.findPendingByMatch(GUILD_A, bracket.matches.m1)).toBeUndefined();
  });

  it('durum beklenen değilse veya başka sunucudansa değiştirmez', () => {
    const id = reportP1Wins();
    expect(reports.setStatus(GUILD_A, id, ['itiraz'], 'kabul', 'org', T2)).toBe(false);
    expect(reports.setStatus(GUILD_B, id, ['beklemede'], 'kabul', 'org', T2)).toBe(false);
    expect(reports.findPendingByMatch(GUILD_A, bracket.matches.m1).status).toBe('beklemede');
  });

  it('birden çok bildirimi eskiden yeniye listeler, açık olanların en yenisini döndürür', () => {
    const first = reportP1Wins(GUILD_A, T1);
    reports.setStatus(GUILD_A, first, ['beklemede'], 'gecersiz', 'org', T2);
    const second = reports.create(
      GUILD_A,
      {
        matchId: bracket.matches.m1,
        reporterDiscordId: bracket.players.p2.discordId,
        winnerId: bracket.players.p2.id,
        winnerScore: 2,
        loserScore: 0,
      },
      T2,
    );

    expect(reports.listByMatch(GUILD_A, bracket.matches.m1).map((r) => r.id)).toEqual([
      first,
      second,
    ]);
    expect(reports.findPendingByMatch(GUILD_A, bracket.matches.m1).id).toBe(second);
    expect(reports.listByMatch(GUILD_B, bracket.matches.m1)).toEqual([]);
  });
});
