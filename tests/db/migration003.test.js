/**
 * 003_havuzlar_ve_lobi.sql: havuz tabloları, ranked_matches lobi kolonları ve eski verinin taşınması.
 */
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MEMORY_PATH, openDatabase } from '../../src/db/connection.js';
import { createRepositories } from '../../src/db/index.js';
import { migrate, MIGRATIONS_DIR } from '../../src/db/migrate.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';

describe('003 — eski verinin taşınması', () => {
  let db;
  beforeEach(() => {
    db = openDatabase(MEMORY_PATH);
  });
  afterEach(() => db.close());

  it('002 sonrası tamamlanmış maçların sonuç türü "skor" olur; diğerleri boş', () => {
    const upTo2 = mkdtempSync(join(tmpdir(), 'lumia-mig-'));
    try {
      for (const f of ['001_baslangic_semasi.sql', '002_eslestirme_ve_mod_elo.sql']) {
        copyFileSync(join(MIGRATIONS_DIR, f), join(upTo2, f));
      }
      migrate(db, upTo2);
    } finally {
      rmSync(upTo2, { recursive: true, force: true });
    }
    const insert = db.prepare(
      `INSERT INTO ranked_matches (guild_id, mode, status, winner_team, team1_score, team2_score)
       VALUES (?, '1v1', ?, ?, ?, ?)`,
    );
    insert.run(GUILD_A, 'tamamlandi', 1, 3, 1);
    insert.run(GUILD_A, 'lobi_bekliyor', null, null, null);
    expect(migrate(db)).toEqual(['003_havuzlar_ve_lobi.sql']);
    expect(
      db.prepare('SELECT status, result_type AS r FROM ranked_matches ORDER BY id').all(),
    ).toEqual([
      { status: 'tamamlandi', r: 'skor' },
      { status: 'lobi_bekliyor', r: null },
    ]);
    createRepositories(db); // hazır ifadeler yeni şemayla derlenir
  });
});

describe('ranked_matches lobi kolonları', () => {
  let t, p1, p2, id;
  beforeEach(() => {
    t = createTestDb();
    [p1, p2] = [1, 2].map((n) => linkedPlayer(t, n));
    id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
  });
  afterEach(() => t.close());

  it('setLobby maçı devam_ediyor yapar; setRolls roll ve ilk seçimi yazar', () => {
    expect(t.repos.rankedMatches.setLobby(GUILD_A, id, 110457193, '2026-12-22T12:00:00.000Z')).toBe(
      true,
    );
    expect(
      t.repos.rankedMatches.setRolls(GUILD_A, id, {
        team1Roll: 77,
        team2Roll: 12,
        firstPickTeam: 1,
      }),
    ).toBe(true);
    expect(t.repos.rankedMatches.findById(GUILD_A, id)).toMatchObject({
      status: 'devam_ediyor',
      lobbyId: 110457193,
      team1Roll: 77,
      team2Roll: 12,
      firstPickTeam: 1,
      resultType: null,
    });
  });

  it('roll 0–100 dışı ve geçersiz takım reddedilir', () => {
    expect(() =>
      t.repos.rankedMatches.setRolls(GUILD_A, id, {
        team1Roll: 101,
        team2Roll: 1,
        firstPickTeam: 1,
      }),
    ).toThrow(/CHECK/);
    expect(() =>
      t.repos.rankedMatches.setRolls(GUILD_A, id, { team1Roll: 1, team2Roll: 2, firstPickTeam: 3 }),
    ).toThrow(/CHECK/);
  });

  it('bitmiş maça lobi bilgisi yazılmaz', () => {
    t.repos.transactions.cancelRankedMatch(GUILD_A, { matchId: id, reason: 'x', actorId: 'x' });
    expect(t.repos.rankedMatches.setLobby(GUILD_A, id, 5)).toBe(false);
    expect(
      t.repos.rankedMatches.setRolls(GUILD_A, id, { team1Roll: 1, team2Roll: 2, firstPickTeam: 2 }),
    ).toBe(false);
  });
});
