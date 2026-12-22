/**
 * 001_baslangic_semasi.sql testleri: tablolar oluşuyor mu, kısıtlar hatalı veriyi reddediyor mu?
 * Her test temiz bir bellek içi veritabanı kullanır.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MEMORY_PATH, openDatabase } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrate.js';

const GUILD = '111111111111111111';
const OTHER_GUILD = '222222222222222222';

let db;
beforeEach(() => {
  db = openDatabase(MEMORY_PATH);
  migrate(db);
});
afterEach(() => db.close());

/** @param {string} discordId */
function addPlayer(discordId) {
  return Number(
    db.prepare('INSERT INTO players (discord_id) VALUES (?)').run(discordId).lastInsertRowid,
  );
}

/** @param {object} [overrides] */
function addTournament(overrides = {}) {
  const t = { guild_id: GUILD, name: 'Kış Kupası', max_participants: 8, ...overrides };
  return Number(
    db
      .prepare(
        `INSERT INTO tournaments (guild_id, name, max_participants, status, created_by)
         VALUES (@guild_id, @name, @max_participants, coalesce(@status, 'kayit_acik'), '333333333333333333')`,
      )
      .run({ status: null, ...t }).lastInsertRowid,
  );
}

describe('başlangıç şeması', () => {
  it('tüm tabloları oluşturur', () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => r.name);
    expect(tables).toEqual([
      'audit_log',
      'guild_settings',
      'map_pool_maps',
      'map_pools',
      'match_reports',
      'matches',
      'player_ratings',
      'players',
      'ranked_match_players',
      'ranked_matches',
      'rating_history',
      'schema_version',
      'tournament_participants',
      'tournaments',
    ]);
  });

  it('varsayılan zaman damgası ISO 8601 UTC biçimindedir', () => {
    const id = addPlayer('100000000000000001');
    const { created_at } = db.prepare('SELECT created_at FROM players WHERE id = ?').get(id);
    expect(created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('players', () => {
  it('aynı Discord hesabını iki kez eklemez', () => {
    addPlayer('100000000000000001');
    expect(() => addPlayer('100000000000000001')).toThrow(/UNIQUE/);
  });

  it('geçersiz Discord kimliğini reddeder', () => {
    expect(() => addPlayer('abc')).toThrow(/CHECK/);
    expect(() => addPlayer('12345678901234567x')).toThrow(/CHECK/);
  });

  it('bir osu! hesabı yalnızca bir Discord hesabına bağlanabilir', () => {
    const link = db.prepare(
      "UPDATE players SET osu_user_id = ?, osu_username = 'oyuncu', linked_at = 'x' WHERE id = ?",
    );
    link.run(42, addPlayer('100000000000000001'));
    expect(() => link.run(42, addPlayer('100000000000000002'))).toThrow(/UNIQUE/);
  });

  it('STRICT: yanlış türde değeri reddeder', () => {
    const id = addPlayer('100000000000000001');
    expect(() =>
      db.prepare('UPDATE players SET osu_rank = ? WHERE id = ?').run('birinci', id),
    ).toThrow(/cannot store TEXT value in INTEGER column/);
  });
});

describe('tournaments', () => {
  it('izin verilmeyen durumu reddeder', () => {
    expect(() => addTournament({ status: 'bitti' })).toThrow(/CHECK/);
  });

  it('katılımcı sınırı 2–64 dışında olamaz', () => {
    expect(() => addTournament({ max_participants: 1 })).toThrow(/CHECK/);
    expect(() => addTournament({ max_participants: 65 })).toThrow(/CHECK/);
    expect(() => addTournament({ name: 'A', max_participants: 2 })).not.toThrow();
    expect(() => addTournament({ name: 'B', max_participants: 64 })).not.toThrow();
  });

  it('64 karakterden uzun adı reddeder', () => {
    expect(() => addTournament({ name: 'x'.repeat(65) })).toThrow(/CHECK/);
  });

  it('aktif turnuva adı sunucu içinde benzersizdir, bitenler ve başka sunucu engel olmaz', () => {
    addTournament();
    expect(() => addTournament()).toThrow(/UNIQUE/);
    expect(() => addTournament({ guild_id: OTHER_GUILD })).not.toThrow();

    db.prepare("UPDATE tournaments SET status = 'iptal' WHERE guild_id = ?").run(GUILD);
    expect(() => addTournament()).not.toThrow();
  });
});

describe('tournament_participants', () => {
  it('aynı oyuncu aynı turnuvaya iki kez eklenemez', () => {
    const t = addTournament();
    const p = addPlayer('100000000000000001');
    const join = db.prepare(
      'INSERT INTO tournament_participants (tournament_id, player_id) VALUES (?, ?)',
    );
    join.run(t, p);
    expect(() => join.run(t, p)).toThrow(/UNIQUE/);
  });

  it('var olmayan oyuncu veya turnuva eklenemez', () => {
    const join = db.prepare(
      'INSERT INTO tournament_participants (tournament_id, player_id) VALUES (?, ?)',
    );
    expect(() => join.run(999, 999)).toThrow(/FOREIGN KEY/);
  });
});

describe('matches', () => {
  let t, p1, p2, p3;
  const insertMatch = (fields) =>
    db
      .prepare(
        `INSERT INTO matches (tournament_id, guild_id, round, position, player1_id, player2_id, winner_id, status)
         VALUES (@t, @g, @round, @position, @p1, @p2, @winner, @status)`,
      )
      .run({
        t,
        g: GUILD,
        round: 1,
        position: 1,
        p1,
        p2,
        winner: null,
        status: 'bekliyor',
        ...fields,
      });

  beforeEach(() => {
    t = addTournament();
    p1 = addPlayer('100000000000000001');
    p2 = addPlayer('100000000000000002');
    p3 = addPlayer('100000000000000003');
  });

  it('kazanan yalnızca maçın oyuncularından biri olabilir', () => {
    expect(() => insertMatch({ winner: p3, status: 'onaylandi' })).toThrow(/CHECK/);
    expect(() => insertMatch({ winner: p1, status: 'onaylandi' })).not.toThrow();
  });

  it('oyuncu kendisiyle eşleşemez', () => {
    expect(() => insertMatch({ p2: p1 })).toThrow(/CHECK/);
  });

  it('onaylanan maçın kazananı olmalı', () => {
    expect(() => insertMatch({ status: 'onaylandi' })).toThrow(/CHECK/);
  });

  it('aynı tur ve sırada iki maç olamaz', () => {
    insertMatch({});
    expect(() => insertMatch({})).toThrow(/UNIQUE/);
  });

  it('izin verilmeyen durumu reddeder', () => {
    expect(() => insertMatch({ status: 'oynandi' })).toThrow(/CHECK/);
  });
});

describe('match_reports, player_ratings, rating_history, audit_log', () => {
  it('kazananın skoru kaybedenden büyük olmalı', () => {
    const t = addTournament();
    const p1 = addPlayer('100000000000000001');
    const p2 = addPlayer('100000000000000002');
    const matchId = db
      .prepare(
        `INSERT INTO matches (tournament_id, guild_id, round, position, player1_id, player2_id)
         VALUES (?, ?, 1, 1, ?, ?)`,
      )
      .run(t, GUILD, p1, p2).lastInsertRowid;
    const report = db.prepare(
      `INSERT INTO match_reports (match_id, reporter_discord_id, winner_id, winner_score, loser_score)
       VALUES (?, '100000000000000001', ?, ?, ?)`,
    );
    expect(() => report.run(matchId, p1, 1, 2)).toThrow(/CHECK/);
    expect(() => report.run(matchId, p1, 2, 1)).not.toThrow();
  });

  it('ELO varsayılan 1000, tabanın altına inemez', () => {
    const p = addPlayer('100000000000000001');
    db.prepare("INSERT INTO player_ratings (guild_id, mode, player_id) VALUES (?, '1v1', ?)").run(
      GUILD,
      p,
    );
    const row = db
      .prepare('SELECT elo FROM player_ratings WHERE guild_id = ? AND player_id = ?')
      .get(GUILD, p);
    expect(row.elo).toBe(1000);
    expect(() =>
      db.prepare('UPDATE player_ratings SET elo = 99 WHERE player_id = ?').run(p),
    ).toThrow(/CHECK/);
  });

  it('rating_history: delta = elo_after - elo_before olmalı', () => {
    const t = addTournament();
    const p1 = addPlayer('100000000000000001');
    const p2 = addPlayer('100000000000000002');
    const matchId = db
      .prepare(
        `INSERT INTO matches (tournament_id, guild_id, round, position, player1_id, player2_id)
         VALUES (?, ?, 1, 1, ?, ?)`,
      )
      .run(t, GUILD, p1, p2).lastInsertRowid;
    const insert = db.prepare(
      `INSERT INTO rating_history (guild_id, mode, player_id, match_id, elo_before, elo_after, delta, reason)
       VALUES (?, '1v1', ?, ?, 1000, 1016, ?, 'mac')`,
    );
    expect(() => insert.run(GUILD, p1, matchId, 20)).toThrow(/CHECK/);
    expect(() => insert.run(GUILD, p1, matchId, 16)).not.toThrow();
  });

  it('audit_log details alanı geçerli JSON olmalı', () => {
    const insert = db.prepare(
      `INSERT INTO audit_log (guild_id, actor_discord_id, action, details) VALUES (?, '100000000000000001', 'turnuva_olustur', ?)`,
    );
    expect(() => insert.run(GUILD, '{bozuk')).toThrow(/CHECK/);
    expect(() => insert.run(GUILD, JSON.stringify({ tournamentId: 1 }))).not.toThrow();
  });
});
