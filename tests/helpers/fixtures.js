/**
 * Testler için hazır veri. Eşleşme ağacı burada doğrudan SQL ile kurulur
 * (gerçek ağaç üretimi transactions.js / Faz 6 işidir).
 */

const ORGANIZER = '100000000000000001';

/**
 * @param {{ repos: import('../../src/db/index.js').Repositories }} t
 * @param {number} n
 */
export function linkedPlayer(t, n) {
  const p = t.repos.players.getOrCreate(`2000000000000000${String(n).padStart(2, '0')}`);
  t.repos.players.linkOsuAccount(p.id, {
    osuUserId: 5000 + n,
    username: `oyuncu${n}`,
    countryCode: 'TR',
    rank: 1000 * n,
    pp: null,
    avatarUrl: null,
  });
  return t.repos.players.findById(p.id);
}

/**
 * 4 oyunculu, başlamış bir turnuva: 1. tur iki maç (p1–p2, p3–p4), final boş.
 * @param {{ db: import('better-sqlite3').Database, repos: import('../../src/db/index.js').Repositories }} t
 * @param {string} guildId
 * @param {number} [playerOffset] Aynı veritabanında ikinci turnuva için farklı oyuncular
 */
export function seedBracket(t, guildId, playerOffset = 0) {
  const [p1, p2, p3, p4] = [1, 2, 3, 4].map((n) => linkedPlayer(t, n + playerOffset));
  const tournamentId = t.repos.tournaments.create(guildId, {
    name: `Kupa ${playerOffset}`,
    maxParticipants: 4,
    bestOf: 3,
    createdBy: ORGANIZER,
  });
  for (const p of [p1, p2, p3, p4]) {
    t.repos.participants.add(guildId, tournamentId, p.id, p.osuRank);
  }
  t.repos.tournaments.transitionStatus(guildId, tournamentId, 'kayit_acik', 'devam_ediyor');

  const insert = t.db.prepare(`
    INSERT INTO matches (tournament_id, guild_id, round, position, player1_id, player2_id, next_match_id, next_slot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const final = Number(
    insert.run(tournamentId, guildId, 2, 1, null, null, null, null).lastInsertRowid,
  );
  const m1 = Number(
    insert.run(tournamentId, guildId, 1, 1, p1.id, p2.id, final, 1).lastInsertRowid,
  );
  const m2 = Number(
    insert.run(tournamentId, guildId, 1, 2, p3.id, p4.id, final, 2).lastInsertRowid,
  );

  return { tournamentId, players: { p1, p2, p3, p4 }, matches: { m1, m2, final } };
}

/**
 * Maçı doğrudan sonuçlandırır (geçmiş sorgularını test etmek için).
 * @param {{ db: import('better-sqlite3').Database }} t
 */
export function finishMatch(t, matchId, winnerId, p1Score, p2Score, confirmedAt) {
  t.db
    .prepare(
      `UPDATE matches SET winner_id = ?, player1_score = ?, player2_score = ?,
              status = 'onaylandi', confirmed_by = ?, confirmed_at = ?
        WHERE id = ?`,
    )
    .run(winnerId, p1Score, p2Score, ORGANIZER, confirmedAt, matchId);
}

/**
 * Eşleştirme maçı (Faz 7): kuyruk taramasının yazacağı kaydın aynısı.
 * @param {{ repos: import('../../src/db/index.js').Repositories }} t
 * @param {string} guildId
 * @param {'1v1' | '2v2'} mode
 * @param {[number[], number[]]} teams players.id listeleri
 * @returns {number} ranked_matches.id
 */
export function seedRankedMatch(t, guildId, mode, teams) {
  const result = t.repos.transactions.createRankedMatch(guildId, { mode, teams });
  if (!result.ok) throw new Error(`Eşleşme kurulamadı: ${result.reason}`);
  return result.matchId;
}
