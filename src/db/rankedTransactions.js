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
 * @typedef {object} CompleteRankedMatchInput
 * @property {number} matchId
 * @property {1 | 2} winnerTeam
 * @property {number} team1Score
 * @property {number} team2Score
 * @property {string} actorId Sonucu kesinleştiren kişi (onaylayan rakip) veya SYSTEM_ACTOR
 * @property {'skor' | 'hukmen'} [resultType] Varsayılan `skor`; `hukmen`: rakip lobiye gelmedi
 * @property {import('./repositories/ratingRepository.js').RatingChange[]} ratingChanges Maçtaki
 *   HER oyuncu için bir değişim (servis katmanında `services/elo.js` ile hesaplanır)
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

  const finishMatch = db.prepare(`
    UPDATE ranked_matches
       SET status = 'tamamlandi', winner_team = @winnerTeam,
           team1_score = @team1Score, team2_score = @team2Score,
           confirmed_by = @actorId, finished_at = @now, result_type = @resultType,
           reported_by = NULL, reported_team = NULL, reported_team1_score = NULL,
           reported_team2_score = NULL, reported_at = NULL
     WHERE guild_id = @guildId AND id = @matchId AND status IN ('lobi_bekliyor', 'devam_ediyor')`);

  /**
   * @param {string} guildId
   * @param {CompleteRankedMatchInput} input
   * @returns {{ ok: true } | { ok: false, reason: 'mac_bulunamadi' | 'durum_uygun_degil' }}
   */
  function completeRankedMatchTx(guildId, input) {
    const { matchId, winnerTeam, team1Score, team2Score, actorId, ratingChanges } = input;
    const resultType = input.resultType ?? 'skor';
    if (resultType !== 'skor' && resultType !== 'hukmen') throw new Error('Geçersiz sonuç türü');
    const now = input.now ?? new Date().toISOString();

    const match = repos.rankedMatches.findById(guildId, matchId);
    if (!match) return { ok: false, reason: 'mac_bulunamadi' };
    if (match.status !== 'lobi_bekliyor' && match.status !== 'devam_ediyor') {
      return { ok: false, reason: 'durum_uygun_degil' };
    }
    const [winnerScore, loserScore] =
      winnerTeam === 1 ? [team1Score, team2Score] : [team2Score, team1Score];
    if (!(winnerTeam === 1 || winnerTeam === 2) || !(winnerScore > loserScore && loserScore >= 0)) {
      throw new Error('Kazanan takımın skoru büyük olmalı');
    }

    // ELO değişimleri tam olarak maçtaki oyuncular için, maçın modunda ve doğru sonuçla olmalı.
    const teamOf = new Map(match.players.map((p) => [p.playerId, p.team]));
    if (
      ratingChanges.length !== teamOf.size ||
      new Set(ratingChanges.map((c) => c.playerId)).size !== teamOf.size
    ) {
      throw new Error('ELO değişimleri maçtaki her oyuncu için bir kez olmalı');
    }
    for (const change of ratingChanges) {
      const team = teamOf.get(change.playerId);
      if (team === undefined) throw new Error('ELO değişimi maçta olmayan bir oyuncuya ait');
      if (change.rankedMatchId !== matchId || change.matchId !== undefined) {
        throw new Error('ELO değişimi başka bir maça ait');
      }
      if (change.mode !== match.mode || change.reason !== 'mac') {
        throw new Error('ELO değişiminin modu veya nedeni maça uymuyor');
      }
      if (change.outcome !== (team === winnerTeam ? 'win' : 'loss')) {
        throw new Error('ELO değişiminin sonucu kazanan takıma uymuyor');
      }
    }

    // 1) Maç sonucu (bekleyen bildirim temizlenir)
    if (
      finishMatch.run({
        guildId,
        matchId,
        winnerTeam,
        team1Score,
        team2Score,
        actorId,
        now,
        resultType,
      }).changes !== 1
    ) {
      return { ok: false, reason: 'durum_uygun_degil' };
    }
    // 2) ELO + geçmiş: eloBefore güncel değerle uyuşmazsa hata → her şey geri alınır.
    for (const change of ratingChanges) repos.ratings.applyChange(guildId, change, now);

    // 3) Denetim kaydı
    repos.audit.log({
      guildId,
      actorId,
      action: 'eslesme_sonuc',
      targetType: 'ranked_match',
      targetId: matchId,
      details: {
        mode: match.mode,
        winnerTeam,
        score: `${team1Score}-${team2Score}`,
        resultType,
        elo: ratingChanges.map((c) => ({
          playerId: c.playerId,
          from: c.eloBefore,
          to: c.eloAfter,
        })),
      },
    });
    return { ok: true };
  }

  /**
   * @param {string} guildId
   * @param {{ matchId: number, reportedBy: string, reportedTeam: 1 | 2, team1Score: number, team2Score: number, now?: string }} input
   * @returns {{ ok: true, reportedAt: string } | { ok: false, reason: 'durum_uygun_degil' }}
   */
  function reportRankedResultTx(guildId, input) {
    const now = input.now ?? new Date().toISOString();
    if (input.team1Score === input.team2Score) throw new Error('Bildirilen skor berabere olamaz');
    if (!repos.rankedMatches.setReport(guildId, input.matchId, { ...input, now })) {
      return { ok: false, reason: 'durum_uygun_degil' };
    }
    repos.audit.log({
      guildId,
      actorId: input.reportedBy,
      action: 'eslesme_bildir',
      targetType: 'ranked_match',
      targetId: input.matchId,
      details: { team: input.reportedTeam, score: `${input.team1Score}-${input.team2Score}` },
    });
    return { ok: true, reportedAt: now };
  }

  /**
   * @param {string} guildId
   * @param {{ matchId: number, reportedAt: string, actorId: string }} input
   * @returns {{ ok: true } | { ok: false, reason: 'durum_degisti' }}
   */
  function disputeRankedResultTx(guildId, { matchId, reportedAt, actorId }) {
    if (!repos.rankedMatches.clearReport(guildId, matchId, reportedAt)) {
      return { ok: false, reason: 'durum_degisti' };
    }
    repos.audit.log({
      guildId,
      actorId,
      action: 'eslesme_itiraz',
      targetType: 'ranked_match',
      targetId: matchId,
      details: { reportedAt },
    });
    return { ok: true };
  }

  const cancelMatch = db.prepare(`
    UPDATE ranked_matches
       SET status = 'iptal', cancel_reason = @reason, finished_at = @now,
           reported_by = NULL, reported_team = NULL, reported_team1_score = NULL,
           reported_team2_score = NULL, reported_at = NULL
     WHERE guild_id = @guildId AND id = @matchId AND status IN ('lobi_bekliyor', 'devam_ediyor')`);

  /**
   * @param {string} guildId
   * @param {{ matchId: number, reason: string, actorId: string, now?: string }} input
   * @returns {{ ok: true } | { ok: false, reason: 'durum_uygun_degil' }}
   */
  function cancelRankedMatchTx(guildId, { matchId, reason, actorId, now }) {
    if (typeof reason !== 'string' || reason.length === 0 || reason.length > 500) {
      throw new Error('İptal sebebi 1–500 karakter olmalı');
    }
    const at = now ?? new Date().toISOString();
    if (cancelMatch.run({ guildId, matchId, reason, now: at }).changes !== 1) {
      return { ok: false, reason: 'durum_uygun_degil' };
    }
    repos.audit.log({
      guildId,
      actorId,
      action: 'eslesme_iptal',
      targetType: 'ranked_match',
      targetId: matchId,
      details: { reason },
    });
    return { ok: true };
  }

  const createRankedMatch = db.transaction(createRankedMatchTx);
  const cancelRankedMatch = db.transaction(cancelRankedMatchTx);
  const reportRankedResult = db.transaction(reportRankedResultTx);
  const disputeRankedResult = db.transaction(disputeRankedResultTx);
  const completeRankedMatch = db.transaction(completeRankedMatchTx);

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

    /**
     * Eşleştirme maçının sonucunu kesinleştirir: maç `tamamlandi`, tüm oyuncuların ELO'su ve
     * `rating_history` satırları, denetim kaydı — hepsi aynı transaction'da.
     * Başarısızlık nedenleri: `mac_bulunamadi`, `durum_uygun_degil` (maç bitmiş/iptal edilmiş).
     * @param {string} guildId
     * @param {CompleteRankedMatchInput} input
     */
    completeRankedMatch(guildId, input) {
      return completeRankedMatch.immediate(guildId, input);
    },

    /**
     * Bitmemiş maçı iptal eder (iki takımın onayı veya zaman aşımı): maç `iptal`, sebep, bitiş
     * zamanı, bekleyen bildirim silinir, denetim kaydı. **ELO değişmez.** Maç bitmişse
     * `durum_uygun_degil`.
     * @param {string} guildId
     * @param {Parameters<typeof cancelRankedMatchTx>[1]} input
     */
    cancelRankedMatch(guildId, input) {
      return cancelRankedMatch.immediate(guildId, input);
    },

    /**
     * Geçici sonuç yolu: bekleyen bildirim + denetim kaydı. Maç bitmişse veya zaten bekleyen
     * bildirim varsa `durum_uygun_degil`.
     * @param {string} guildId
     * @param {Parameters<typeof reportRankedResultTx>[1]} input
     */
    reportRankedResult(guildId, input) {
      return reportRankedResult.immediate(guildId, input);
    },

    /**
     * Rakibin itirazı: bekleyen bildirim silinir (maç sürer), denetim kaydı yazılır.
     * Bildirim bu arada değiştiyse veya maç bittiyse `durum_degisti`.
     * @param {string} guildId
     * @param {Parameters<typeof disputeRankedResultTx>[1]} input
     */
    disputeRankedResult(guildId, input) {
      return disputeRankedResult.immediate(guildId, input);
    },
  };
}
