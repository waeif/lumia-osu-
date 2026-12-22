/**
 * 002_eslestirme_ve_mod_elo.sql: mod bazlı ELO, eşleştirme maçları ve kısıtları.
 */
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MEMORY_PATH, openDatabase } from '../../src/db/connection.js';
import { migrate, MIGRATIONS_DIR } from '../../src/db/migrate.js';

const GUILD = '111111111111111111';

let db;
beforeEach(() => {
  db = openDatabase(MEMORY_PATH);
});
afterEach(() => db.close());

const addPlayer = (discordId) =>
  Number(db.prepare('INSERT INTO players (discord_id) VALUES (?)').run(discordId).lastInsertRowid);

const addRankedMatch = (fields = {}) =>
  Number(
    db
      .prepare(
        `INSERT INTO ranked_matches (guild_id, mode, status, winner_team, team1_score, team2_score)
         VALUES (@guild, @mode, @status, @winner, @s1, @s2)`,
      )
      .run({
        guild: GUILD,
        mode: '1v1',
        status: 'lobi_bekliyor',
        winner: null,
        s1: null,
        s2: null,
        ...fields,
      }).lastInsertRowid,
  );

describe('002 — eski verinin taşınması', () => {
  it('001 sonrası ELO ve geçmiş satırları 1v1 olarak korunur', () => {
    const onlyFirst = mkdtempSync(join(tmpdir(), 'lumia-mig-'));
    try {
      copyFileSync(
        join(MIGRATIONS_DIR, '001_baslangic_semasi.sql'),
        join(onlyFirst, '001_baslangic_semasi.sql'),
      );
      migrate(db, onlyFirst);
    } finally {
      rmSync(onlyFirst, { recursive: true, force: true });
    }
    const p = addPlayer('100000000000000001');
    const t = db
      .prepare(
        `INSERT INTO tournaments (guild_id, name, max_participants, created_by)
         VALUES (?, 'Eski', 4, '100000000000000001')`,
      )
      .run(GUILD).lastInsertRowid;
    const m = db
      .prepare(
        `INSERT INTO matches (tournament_id, guild_id, round, position, player1_id)
         VALUES (?, ?, 1, 1, ?)`,
      )
      .run(t, GUILD, p).lastInsertRowid;
    db.prepare(
      `INSERT INTO player_ratings (guild_id, player_id, elo, matches_played, wins, losses)
       VALUES (?, ?, 1016, 1, 1, 0)`,
    ).run(GUILD, p);
    db.prepare(
      `INSERT INTO rating_history (guild_id, player_id, match_id, elo_before, elo_after, delta, reason)
       VALUES (?, ?, ?, 1000, 1016, 16, 'mac')`,
    ).run(GUILD, p, m);

    expect(migrate(db)).toEqual(['002_eslestirme_ve_mod_elo.sql', '003_havuzlar_ve_lobi.sql']);
    expect(db.prepare('SELECT mode, elo, wins FROM player_ratings').all()).toEqual([
      { mode: '1v1', elo: 1016, wins: 1 },
    ]);
    expect(
      db.prepare('SELECT mode, match_id, ranked_match_id, delta FROM rating_history').all(),
    ).toEqual([{ mode: '1v1', match_id: Number(m), ranked_match_id: null, delta: 16 }]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });
});

describe('002 — kısıtlar', () => {
  beforeEach(() => migrate(db));

  it('aynı oyuncunun her mod için ayrı ELO satırı olur', () => {
    const p = addPlayer('100000000000000001');
    const insert = db.prepare(
      'INSERT INTO player_ratings (guild_id, mode, player_id, elo) VALUES (?, ?, ?, ?)',
    );
    insert.run(GUILD, '1v1', p, 1100);
    insert.run(GUILD, '2v2', p, 900);
    expect(() => insert.run(GUILD, '1v1', p, 1000)).toThrow(/UNIQUE|PRIMARY/);
    expect(() => insert.run(GUILD, '3v3', p, 1000)).toThrow(/CHECK/);
  });

  it('ranked_matches: durum ve mod yalnızca izinli değerler', () => {
    expect(() => addRankedMatch({ mode: '3v3' })).toThrow(/CHECK/);
    expect(() => addRankedMatch({ status: 'bekliyor' })).toThrow(/CHECK/);
    expect(addRankedMatch()).toBeGreaterThan(0);
  });

  it('ranked_matches: tamamlanan maçın kazananı ve tutarlı skoru olur', () => {
    expect(() => addRankedMatch({ status: 'tamamlandi' })).toThrow(/CHECK/);
    expect(() => addRankedMatch({ status: 'tamamlandi', winner: 1, s1: 1, s2: 2 })).toThrow(
      /CHECK/,
    );
    expect(() => addRankedMatch({ status: 'devam_ediyor', winner: 1, s1: 2, s2: 1 })).toThrow(
      /CHECK/,
    );
    expect(addRankedMatch({ status: 'tamamlandi', winner: 2, s1: 1, s2: 2 })).toBeGreaterThan(0);
  });

  it('ranked_matches: bildirim alanları birlikte dolu, bitmiş maçta bildirim kalmaz', () => {
    const id = addRankedMatch();
    const report = db.prepare(
      `UPDATE ranked_matches SET reported_by = @by, reported_team = @team,
         reported_team1_score = @s1, reported_team2_score = @s2, reported_at = @at WHERE id = @id`,
    );
    const at = '2026-12-21T10:00:00.000Z';
    expect(() => report.run({ id, by: '1', team: 1, s1: 2, s2: null, at })).toThrow(/CHECK/);
    expect(() => report.run({ id, by: '1', team: 1, s1: 2, s2: 2, at })).toThrow(/CHECK/);
    report.run({ id, by: '1', team: 1, s1: 2, s2: 1, at });
    expect(() =>
      db
        .prepare(
          `UPDATE ranked_matches SET status = 'tamamlandi', winner_team = 1, team1_score = 2,
             team2_score = 1 WHERE id = ?`,
        )
        .run(id),
    ).toThrow(/CHECK/);
  });

  it('ranked_match_players: takım 1 veya 2, aynı oyuncu bir maçta bir kez', () => {
    const id = addRankedMatch();
    const p = addPlayer('100000000000000001');
    const insert = db.prepare(
      'INSERT INTO ranked_match_players (ranked_match_id, player_id, team, elo_before) VALUES (?, ?, ?, 1000)',
    );
    expect(() => insert.run(id, p, 3)).toThrow(/CHECK/);
    insert.run(id, p, 1);
    expect(() => insert.run(id, p, 2)).toThrow(/UNIQUE|PRIMARY/);
  });

  it('rating_history: tam olarak bir maça (turnuva veya eşleştirme) bağlıdır', () => {
    const id = addRankedMatch();
    const p = addPlayer('100000000000000001');
    const insert = db.prepare(
      `INSERT INTO rating_history (guild_id, mode, player_id, match_id, ranked_match_id,
                                   elo_before, elo_after, delta, reason)
       VALUES (?, '1v1', ?, NULL, ?, 1000, 1016, 16, 'mac')`,
    );
    expect(() => insert.run(GUILD, p, null)).toThrow(/CHECK/);
    expect(() => insert.run(GUILD, p, id)).not.toThrow();
  });

  it('guild_settings: eşleşme kanalı kolonu eklenir', () => {
    const columns = db.pragma('table_info(guild_settings)').map((c) => c.name);
    expect(columns).toContain('matchmaking_channel_id');
  });

  it('sıralama sorgusu (guild_id, mode, elo) indeksini kullanır', () => {
    const plan = db
      .prepare(
        `EXPLAIN QUERY PLAN SELECT player_id FROM player_ratings
          WHERE guild_id = ? AND mode = ? ORDER BY elo DESC`,
      )
      .all(GUILD, '1v1')
      .map((r) => r.detail)
      .join(' ');
    expect(plan).toMatch(/idx_player_ratings_guild_mode_elo/);
  });
});
