import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import {
  CANCEL_REASONS,
  CANCEL_REQUEST_TTL_MS,
  MATCH_EXPIRY_MS,
  createRankedMatchService,
} from '../../src/services/rankedMatchService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';

const NOW = Date.parse('2026-12-22T12:00:00.000Z');

let t, repos, service, p1, p2, p3, p4, p5, offset;
beforeEach(() => {
  t = createTestDb();
  repos = t.repos;
  offset = 0;
  service = createRankedMatchService({ repos, now: () => NOW + offset });
  [p1, p2, p3, p4, p5] = [1, 2, 3, 4, 5].map((n) => linkedPlayer(t, n));
});
afterEach(() => t.close());

const seed1v1 = (createdAt = new Date(NOW).toISOString()) => {
  const result = repos.transactions.createRankedMatch(GUILD_A, {
    mode: '1v1',
    teams: [[p1.id], [p2.id]],
    now: createdAt,
  });
  return result.matchId;
};

const eloRows = () => t.db.prepare('SELECT COUNT(*) AS n FROM rating_history').get().n;

describe('/mac iptal — iki takımın onayı', () => {
  it('istek → rakip onaylar → maç iptal, ELO değişmez, oyuncular serbest', () => {
    const id = seed1v1();
    const requested = service.requestCancel({ guildId: GUILD_A, discordId: p1.discordId });
    expect(requested).toMatchObject({ kind: 'requested', team: 1 });
    expect(requested.key).toMatch(new RegExp(`^${id}-[0-9a-z]+$`));
    expect(repos.rankedMatches.findById(GUILD_A, id).status).toBe('lobi_bekliyor');

    const { match } = service.confirmCancel({
      guildId: GUILD_A,
      key: requested.key,
      discordId: p2.discordId,
    });
    expect(match).toMatchObject({ status: 'iptal', cancelReason: CANCEL_REASONS.agreed });
    expect(match.finishedAt).toBe('2026-12-22T12:00:00.000Z');
    expect(eloRows()).toBe(0);
    expect(repos.ratings.getOrDefault(GUILD_A, p1.id, '1v1').elo).toBe(STARTING_ELO);
    expect(repos.rankedMatches.findActiveOfPlayer(GUILD_A, p1.id)).toBeUndefined();
    const actions = t.db
      .prepare(
        "SELECT action, actor_discord_id AS actor FROM audit_log WHERE action LIKE 'eslesme_iptal%' ORDER BY id",
      )
      .all();
    expect(actions).toEqual([
      { action: 'eslesme_iptal_iste', actor: p1.discordId },
      { action: 'eslesme_iptal', actor: p2.discordId },
    ]);
  });

  it('rakip de /mac iptal yazarsa anlaşma sayılır', () => {
    const id = seed1v1();
    service.requestCancel({ guildId: GUILD_A, discordId: p1.discordId });
    const outcome = service.requestCancel({ guildId: GUILD_A, discordId: p2.discordId });
    expect(outcome.kind).toBe('cancelled');
    expect(repos.rankedMatches.findById(GUILD_A, id).status).toBe('iptal');
  });

  it('bekleyen sonuç bildirimi iptalle silinir', () => {
    const id = seed1v1();
    service.report({ guildId: GUILD_A, discordId: p1.discordId, own: 3, opponent: 1 });
    service.requestCancel({ guildId: GUILD_A, discordId: p2.discordId });
    service.requestCancel({ guildId: GUILD_A, discordId: p1.discordId });
    expect(repos.rankedMatches.findById(GUILD_A, id)).toMatchObject({
      status: 'iptal',
      reportedBy: null,
    });
  });

  it('isteyen takım kendi isteğini onaylayamaz; 2v2’de takım arkadaşı da onaylayamaz', () => {
    seedRankedMatch(t, GUILD_A, '2v2', [
      [p1.id, p2.id],
      [p3.id, p4.id],
    ]);
    const { key } = service.requestCancel({ guildId: GUILD_A, discordId: p1.discordId });
    for (const discordId of [p1.discordId, p2.discordId]) {
      expect(() => service.confirmCancel({ guildId: GUILD_A, key, discordId })).toThrow(
        /senin takımın istedi/,
      );
    }
    expect(() => service.requestCancel({ guildId: GUILD_A, discordId: p2.discordId })).toThrow(
      /zaten istedi/,
    );
    expect(
      service.confirmCancel({ guildId: GUILD_A, key, discordId: p4.discordId }).match.status,
    ).toBe('iptal');
  });

  it('maçta olmayan kişi onaylayamaz; maçı olmayan istek yapamaz', () => {
    seed1v1();
    const { key } = service.requestCancel({ guildId: GUILD_A, discordId: p1.discordId });
    expect(() => service.confirmCancel({ guildId: GUILD_A, key, discordId: p5.discordId })).toThrow(
      /oynamadığın/,
    );
    expect(() => service.requestCancel({ guildId: GUILD_A, discordId: p5.discordId })).toThrow(
      UserError,
    );
  });

  it('istek 5 dk sonra düşer; eski buton ve sahte anahtar reddedilir', () => {
    const id = seed1v1();
    const { key } = service.requestCancel({ guildId: GUILD_A, discordId: p1.discordId });
    expect(() =>
      service.confirmCancel({ guildId: GUILD_A, key: `${id}-zzzz`, discordId: p2.discordId }),
    ).toThrow(/artık geçerli değil/);
    expect(() =>
      service.confirmCancel({ guildId: GUILD_A, key: 'bozuk', discordId: p2.discordId }),
    ).toThrow(/artık geçerli değil/);
    offset = CANCEL_REQUEST_TTL_MS + 1;
    expect(() => service.confirmCancel({ guildId: GUILD_A, key, discordId: p2.discordId })).toThrow(
      /artık geçerli değil/,
    );
    // Süre dolunca rakibin /mac iptal yazması yeni bir istektir, iptal değil.
    expect(service.requestCancel({ guildId: GUILD_A, discordId: p2.discordId }).kind).toBe(
      'requested',
    );
  });

  it('başka sunucudan onaylanamaz', () => {
    seed1v1();
    const { key } = service.requestCancel({ guildId: GUILD_A, discordId: p1.discordId });
    expect(() => service.confirmCancel({ guildId: GUILD_B, key, discordId: p2.discordId })).toThrow(
      /artık geçerli değil/,
    );
  });

  it('tamamlanmış maçın iptali onaylanamaz (ELO geri alınmaz)', () => {
    const id = seed1v1();
    const { key } = service.requestCancel({ guildId: GUILD_A, discordId: p1.discordId });
    service.complete({ guildId: GUILD_A, matchId: id, team1Score: 3, team2Score: 1, actorId: 'x' });
    expect(() => service.confirmCancel({ guildId: GUILD_A, key, discordId: p2.discordId })).toThrow(
      /zaten sonuçlandı/,
    );
    expect(repos.rankedMatches.findById(GUILD_A, id).status).toBe('tamamlandi');
  });
});

describe('24 saat zaman aşımı', () => {
  it('24 saatten eski bitmemiş maçlar iptal edilir; yeniler ve bitmişler kalır', () => {
    const old = seed1v1(new Date(NOW - MATCH_EXPIRY_MS - 1000).toISOString());
    const fresh = repos.transactions.createRankedMatch(GUILD_B, {
      mode: '1v1',
      teams: [[p3.id], [p4.id]],
      now: new Date(NOW - MATCH_EXPIRY_MS + 60_000).toISOString(),
    }).matchId;

    const cancelled = service.expireStale();
    expect(cancelled.map((m) => [m.guildId, m.id, m.status, m.cancelReason])).toEqual([
      [GUILD_A, old, 'iptal', CANCEL_REASONS.expired],
    ]);
    expect(repos.rankedMatches.findById(GUILD_B, fresh).status).toBe('lobi_bekliyor');
    expect(eloRows()).toBe(0);
    const audit = t.db
      .prepare("SELECT actor_discord_id AS actor FROM audit_log WHERE action = 'eslesme_iptal'")
      .get();
    expect(audit.actor).toBe('lumia');
    // Tekrar çalıştırmak bir şey değiştirmez.
    expect(service.expireStale()).toEqual([]);
  });

  it('iptal edilen maç tekrar eşleşme engelinde sayılmaz; oyuncu kuyruğa girebilir', () => {
    seed1v1(new Date(NOW - MATCH_EXPIRY_MS - 1).toISOString());
    service.expireStale();
    expect(repos.rankedMatches.lastOpponentIds(GUILD_A, p1.id, '1v1')).toEqual([]);
    expect(repos.rankedMatches.findActiveOfPlayer(GUILD_A, p1.id)).toBeUndefined();
  });
});

describe('bot yeniden başlatıldı (Faz 9)', () => {
  it('cancelInterrupted: bitmemiş tüm maçlar (yeni olanlar da) iptal, ELO değişmez', () => {
    const fresh = seed1v1(new Date(NOW).toISOString());
    const cancelled = service.cancelInterrupted();
    expect(cancelled.map((m) => [m.id, m.status, m.cancelReason])).toEqual([
      [fresh, 'iptal', CANCEL_REASONS.restarted],
    ]);
    expect(eloRows()).toBe(0);
    expect(service.cancelInterrupted()).toEqual([]);
  });
});

describe('cancelRankedMatch işlemi', () => {
  it('sebep 1–500 karakter; bitmiş maçta durum_uygun_degil', () => {
    const id = seed1v1();
    expect(() =>
      repos.transactions.cancelRankedMatch(GUILD_A, { matchId: id, reason: '', actorId: 'x' }),
    ).toThrow();
    expect(
      repos.transactions.cancelRankedMatch(GUILD_A, { matchId: id, reason: 'test', actorId: 'x' }),
    ).toEqual({ ok: true });
    expect(
      repos.transactions.cancelRankedMatch(GUILD_A, { matchId: id, reason: 'test', actorId: 'x' }),
    ).toEqual({ ok: false, reason: 'durum_uygun_degil' });
    expect(
      repos.transactions.cancelRankedMatch(GUILD_B, { matchId: id, reason: 'x', actorId: 'x' }),
    ).toEqual({ ok: false, reason: 'durum_uygun_degil' });
  });
});
