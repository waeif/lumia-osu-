/**
 * Eşleştirme maçlarının (Faz 7) çok tablolu işlemleri. `transactions.js` ile aynı kurallar:
 * her biri tek bir IMMEDIATE transaction'dır; beklenen durumlar `{ ok: false, reason }` döner,
 * programlama hataları fırlatılır ve her şey geri alınır. İş kuralı (eşleştirme, ELO hesabı)
 * burada HESAPLANMAZ; servis katmanından hazır gelir.
 */

/** Denetim kaydında otomatik işlemlerin "kim" alanı (kuyruk taraması bir kişi değildir). */
export const SYSTEM_ACTOR = 'lumia';

/** Moda göre takım başına oyuncu sayısı. */
const TEAM_SIZE = Object.freeze({ '1v1': 1, '2v2': 2 });

/**
 * @typedef {object} CreateRankedMatchInput
 * @property {import('./repositories/ratingRepository.js').Mode} mode
 * @property {[number[], number[]]} teams İki takımın oyuncu kimlikleri (players.id)
 * @property {string} [now]
 */

/**
 * @param {import('better-sqlite3').Database} db
 * @param {Omit<import('./index.js').Repositories, 'transactions'>} repos
 */
export function createRankedTransactions(db, repos) {
  const insertMatch = db.prepare(`
    INSERT INTO ranked_matches (guild_id, mode, created_at) VALUES (@guildId, @mode, @now)`);
  const insertPlayer = db.prepare(`
    INSERT INTO ranked_match_players (ranked_match_id, player_id, team, elo_before)
    VALUES (@matchId, @playerId, @team, @eloBefore)`);
  const selectLinked = db.prepare('SELECT osu_user_id AS osuUserId FROM players WHERE id = ?');

  /**
   * @param {string} guildId
   * @param {CreateRankedMatchInput} input
   * @returns {{ ok: true, matchId: number } | { ok: false, reason: 'oyuncu_macta' | 'hesap_bagli_degil' }}
   */
  function createRankedMatchTx(guildId, { mode, teams, now = new Date().toISOString() }) {
    const size = TEAM_SIZE[mode];
    if (!size) throw new Error(`Geçersiz mod: "${mode}"`);
    if (teams.length !== 2 || teams.some((team) => team.length !== size)) {
      throw new Error(`${mode} maçında iki takım ve takım başına ${size} oyuncu olmalı`);
    }
    const all = teams.flat();
    if (new Set(all).size !== all.length) throw new Error('Bir oyuncu maçta iki kez olamaz');

    // Tarama ile yazma arasında oyuncu başka maça girmiş veya hesabını kaldırmış olabilir.
    for (const playerId of all) {
      if ((selectLinked.get(playerId)?.osuUserId ?? null) === null) {
        return { ok: false, reason: 'hesap_bagli_degil' };
      }
      if (repos.rankedMatches.findActiveOfPlayer(guildId, playerId)) {
        return { ok: false, reason: 'oyuncu_macta' };
      }
    }

    const matchId = Number(insertMatch.run({ guildId, mode, now }).lastInsertRowid);
    teams.forEach((team, index) => {
      for (const playerId of team) {
        insertPlayer.run({
          matchId,
          playerId,
          team: index + 1,
          eloBefore: repos.ratings.current(guildId, playerId, mode).elo,
        });
      }
    });

    repos.audit.log({
      guildId,
      actorId: SYSTEM_ACTOR,
      action: 'eslesme_olustur',
      targetType: 'ranked_match',
      targetId: matchId,
      details: { mode, team1: teams[0], team2: teams[1] },
    });
    return { ok: true, matchId };
  }

  const createRankedMatch = db.transaction(createRankedMatchTx);

  return {
    /**
     * Kuyruktan çıkan eşleşmeyi kaydeder: maç (`lobi_bekliyor`), oyuncular ve eşleşme anındaki
     * ELO'ları, denetim kaydı. Oyunculardan biri bu arada başka maça girdiyse (`oyuncu_macta`)
     * veya hesabını kaldırdıysa (`hesap_bagli_degil`) hiçbir şey yazılmaz.
     * @param {string} guildId
     * @param {CreateRankedMatchInput} input
     */
    createRankedMatch(guildId, input) {
      return createRankedMatch.immediate(guildId, input);
    },
  };
}
