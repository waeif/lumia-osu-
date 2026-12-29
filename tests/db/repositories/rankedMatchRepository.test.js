import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, GUILD_A, GUILD_B } from '../../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../../helpers/fixtures.js';
import { STARTING_ELO } from '../../../src/db/repositories/ratingRepository.js';

let t, repos, p1, p2, p3, p4;
beforeEach(() => {
  t = createTestDb();
  repos = t.repos;
  [p1, p2, p3, p4] = [1, 2, 3, 4].map((n) => linkedPlayer(t, n));
});
afterEach(() => t.close());

describe('transactions.createRankedMatch', () => {
  it('maçı, takımları ve eşleşme anındaki ELO’yu yazar; denetim kaydı ekler', () => {
    const id = seedRankedMatch(t, GUILD_A, '2v2', [
      [p1.id, p4.id],
      [p2.id, p3.id],
    ]);
    const match = repos.rankedMatches.findById(GUILD_A, id);
    expect(match).toMatchObject({ mode: '2v2', status: 'lobi_bekliyor', winnerTeam: null });
    expect(match.players.map((p) => [p.playerId, p.team, p.eloBefore])).toEqual([
      [p1.id, 1, STARTING_ELO],
      [p4.id, 1, STARTING_ELO],
      [p2.id, 2, STARTING_ELO],
      [p3.id, 2, STARTING_ELO],
    ]);
    const audit = t.db
      .prepare("SELECT actor_discord_id AS actor FROM audit_log WHERE action = 'eslesme_olustur'")
      .all();
    expect(audit).toEqual([{ actor: 'lumia' }]);
  });

  it('bitmemiş maçı olan oyuncuyla ikinci maç kurulmaz (hiçbir şey yazılmaz)', () => {
    seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    const result = repos.transactions.createRankedMatch(GUILD_A, {
      mode: '1v1',
      teams: [[p1.id], [p3.id]],
    });
    expect(result).toEqual({ ok: false, reason: 'oyuncu_macta' });
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM ranked_matches').get().n).toBe(1);
  });

  it('hesabı bağlı olmayan oyuncuyla maç kurulmaz', () => {
    repos.players.unlinkOsuAccount(p2.id);
    expect(
      repos.transactions.createRankedMatch(GUILD_A, { mode: '1v1', teams: [[p1.id], [p2.id]] }),
    ).toEqual({ ok: false, reason: 'hesap_bagli_degil' });
  });

  it('takım boyutu moda uymazsa veya oyuncu tekrar ederse hata verir', () => {
    expect(() =>
      repos.transactions.createRankedMatch(GUILD_A, {
        mode: '1v1',
        teams: [[p1.id, p3.id], [p2.id]],
      }),
    ).toThrow(/takım başına 1/);
    expect(() =>
      repos.transactions.createRankedMatch(GUILD_A, { mode: '1v1', teams: [[p1.id], [p1.id]] }),
    ).toThrow(/iki kez/);
  });
});

describe('rankedMatchRepository', () => {
  it('findActiveOfPlayer ve activePlayerIds sunucuya özeldir', () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    expect(repos.rankedMatches.findActiveOfPlayer(GUILD_A, p1.id)?.id).toBe(id);
    expect(repos.rankedMatches.findActiveOfPlayer(GUILD_B, p1.id)).toBeUndefined();
    expect(repos.rankedMatches.activePlayerIds(GUILD_A)).toEqual(new Set([p1.id, p2.id]));
    expect(repos.rankedMatches.activePlayerIds(GUILD_B).size).toBe(0);
    expect(repos.rankedMatches.findById(GUILD_B, id)).toBeUndefined();
  });

  it('lastOpponentIds: moddaki son maçın karşı takımı', () => {
    const first = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    t.db.prepare("UPDATE ranked_matches SET status = 'iptal' WHERE id = ?").run(first);
    seedRankedMatch(t, GUILD_A, '1v1', [[p3.id], [p1.id]]);
    expect(repos.rankedMatches.lastOpponentIds(GUILD_A, p1.id, '1v1')).toEqual([p3.id]);
    expect(repos.rankedMatches.lastOpponentIds(GUILD_A, p1.id, '2v2')).toEqual([]);
    expect(repos.rankedMatches.lastOpponentIds(GUILD_B, p1.id, '1v1')).toEqual([]);
  });

  it('setAnnouncement duyurunun yerini saklar', () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    repos.rankedMatches.setAnnouncement(GUILD_A, id, '300000000000000001', '300000000000000002');
    expect(repos.rankedMatches.findById(GUILD_A, id)).toMatchObject({
      announcementChannelId: '300000000000000001',
      announcementMessageId: '300000000000000002',
    });
  });
});
