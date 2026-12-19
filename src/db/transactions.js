/**
 * Birden çok tabloyu değiştiren işlemler. Her biri tek bir transaction'dır: adımlardan biri
 * başarısız olursa (hata fırlatılırsa) hiçbir değişiklik kalmaz — yarım başlamış turnuva
 * veya kazananı sonraki tura yazılmamış maç oluşmaz.
 *
 * Bu fonksiyonlar iş kuralı HESAPLAMAZ: eşleşme ağacı (Faz 6) ve ELO değişimleri (Faz 7)
 * servis katmanında saf fonksiyonlarla hesaplanır ve buraya hazır verilir. Burada yalnızca
 * verinin tutarlılığı denetlenir ve kaydedilir.
 *
 * Dönüş biçimi: beklenen durumlar (ör. turnuvayı başkası önce başlattı) `{ ok: false, reason }`
 * olarak döner; programlama hataları (ör. tutarsız ağaç) hata fırlatır ve her şey geri alınır.
 *
 * Transaction'lar `IMMEDIATE` modda açılır: yazma kilidi en başta alınır, böylece okuma ile
 * yazma arasında başka bir bağlantı (ör. yanlışlıkla ikinci kez çalıştırılan bot) araya giremez.
 */

/**
 * Eşleşme ağacındaki bir maç (Faz 6'daki ağaç üreticisinin çıktısı).
 * @typedef {object} BracketMatch
 * @property {number} round 1 = ilk tur
 * @property {number} position Tur içindeki sıra (1'den başlar)
 * @property {number | null} player1Id
 * @property {number | null} player2Id
 * @property {boolean} [bye] true: rakipsiz tur atlama (yalnızca 1. turda, tek oyuncu)
 */

/**
 * @typedef {object} StartTournamentInput
 * @property {number} tournamentId
 * @property {string} actorId Başlatan organizatör
 * @property {{ playerId: number, seed: number }[]} seeds Tüm katılımcılar
 * @property {BracketMatch[]} matches Tüm turların maçları
 * @property {string} [now]
 */

/**
 * @typedef {object} ConfirmResultInput
 * @property {number} matchId
 * @property {number} winnerId
 * @property {number} player1Score
 * @property {number} player2Score
 * @property {'onaylandi' | 'duzeltildi'} status onaylandi: ilk sonuç; duzeltildi: turnuva yöneticisinin
 *   düzeltmesi (kesinleşmiş maçta veya bildirilmiş/itirazlı maçta)
 * @property {string} actorId Onaylayan/düzelten kişi
 * @property {number | null} [reportId] Kabul edilen bildirim (varsa)
 * @property {string | null} [reason] Düzeltme sebebi (denetim kaydına yazılır)
 * @property {import('./repositories/ratingRepository.js').RatingChange[]} [ratingChanges] Faz 7 doldurur
 * @property {string} [now]
 */

/**
 * @typedef {{ ok: true } | { ok: false, reason: string }} SimpleResult
 */

/**
 * @typedef {object} LinkAccountInput
 * @property {number} playerId
 * @property {import('./repositories/playerRepository.js').OsuProfile} profile Doğrulanmış profil
 * @property {string} [now]
 */

/**
 * @typedef {object} TransitionInput
 * @property {number} tournamentId
 * @property {import('./repositories/tournamentRepository.js').TournamentStatus} from
 * @property {import('./repositories/tournamentRepository.js').TournamentStatus} to
 * @property {string} actorId İşlemi yapan organizatör
 * @property {string} action Denetim kaydı eylemi (ör. "turnuva_kayit_kapat")
 * @property {Record<string, unknown>} [details] Denetim kaydına eklenecek ek bilgi
 */

/**
 * Ağaç yapısını denetler: turlar 1..R, r. turda 2^(R−r) maç, sıralar 1..n, bay maçında tek oyuncu.
 * @param {BracketMatch[]} matches
 * @throws {Error}
 */
function assertValidBracket(matches) {
  if (matches.length === 0) throw new Error('Eşleşme ağacı boş olamaz');
  const rounds = Math.max(...matches.map((m) => m.round));
  for (let round = 1; round <= rounds; round++) {
    const positions = matches
      .filter((m) => m.round === round)
      .map((m) => m.position)
      .sort((a, b) => a - b);
    const expected = 2 ** (rounds - round);
    if (positions.length !== expected || positions.some((p, i) => p !== i + 1)) {
      throw new Error(`Eşleşme ağacı tutarsız: ${round}. turda 1..${expected} sıralı maç olmalı`);
    }
  }
  for (const m of matches) {
    const playerCount = (m.player1Id === null ? 0 : 1) + (m.player2Id === null ? 0 : 1);
    if (m.bye && (m.round !== 1 || playerCount !== 1)) {
      throw new Error(`Bay maçı yalnızca 1. turda ve tek oyunculu olabilir (sıra ${m.position})`);
    }
    if (!m.bye && m.round === 1 && playerCount !== 2) {
      throw new Error(`1. tur maçında iki oyuncu olmalı (sıra ${m.position})`);
    }
    if (m.round > 1 && playerCount !== 0) {
      throw new Error('İleri tur maçları boş oluşturulmalı');
    }
  }
}

/** Kesinleşmiş (kazananı sonraki maça yazılmış) maç durumları; `bay` buraya girmez (düzeltilemez). */
const FINAL_STATUSES = new Set(['onaylandi', 'duzeltildi']);

/**
 * @typedef {object} ReportResultInput
 * @property {number} matchId
 * @property {string} reporterDiscordId Bildiren oyuncu
 * @property {number} winnerId
 * @property {number} winnerScore
 * @property {number} loserScore
 * @property {string} [now]
 */

/**
 * @typedef {object} DisputeInput
 * @property {number} matchId
 * @property {number} reportId İtiraz edilen bildirim
 * @property {string} actorId İtiraz eden rakip
 * @property {Omit<ReportResultInput, 'matchId' | 'now'> | null} [counter] Ters bildirim (rakibin kendi sonucu)
 * @property {string} [now]
 */

/**
 * @param {import('better-sqlite3').Database} db
 * @param {Omit<import('./index.js').Repositories, 'transactions'>} repos
 */
export function createTransactions(db, repos) {
  const selectParticipantIds = db.prepare(
    'SELECT player_id AS playerId FROM tournament_participants WHERE tournament_id = ?',
  );
  const updateSeed = db.prepare(
    'UPDATE tournament_participants SET seed = ? WHERE tournament_id = ? AND player_id = ?',
  );
  const insertMatch = db.prepare(`
    INSERT INTO matches (tournament_id, guild_id, round, position, player1_id, player2_id,
                         winner_id, status, next_match_id, next_slot, confirmed_by, confirmed_at)
    VALUES (@tournamentId, @guildId, @round, @position, @player1Id, @player2Id,
            @winnerId, @status, @nextMatchId, @nextSlot, @confirmedBy, @confirmedAt)`);
  // Kazananı sonraki maçın ilgili slotuna yazar; yalnızca o maç henüz oynanmadıysa.
  // Kolon adı parametre olamayacağı için iki ayrı sabit ifade kullanılır.
  const placeInSlot = {
    1: db.prepare(`UPDATE matches SET player1_id = @playerId
                    WHERE guild_id = @guildId AND id = @id AND status = 'bekliyor'`),
    2: db.prepare(`UPDATE matches SET player2_id = @playerId
                    WHERE guild_id = @guildId AND id = @id AND status = 'bekliyor'`),
  };
  const selectMatchForResult = db.prepare(`
    SELECT m.id, m.tournament_id AS tournamentId, m.player1_id AS player1Id,
           m.player2_id AS player2Id, m.winner_id AS winnerId, m.status,
           m.next_match_id AS nextMatchId, m.next_slot AS nextSlot,
           t.status AS tournamentStatus,
           n.status AS nextStatus
      FROM matches m
      JOIN tournaments t   ON t.id = m.tournament_id
      LEFT JOIN matches n  ON n.id = m.next_match_id
     WHERE m.guild_id = ? AND m.id = ?`);
  const updateMatchResult = db.prepare(`
    UPDATE matches
       SET winner_id = @winnerId, player1_score = @player1Score, player2_score = @player2Score,
           status = @status, confirmed_by = @actorId, confirmed_at = @now
     WHERE guild_id = @guildId AND id = @matchId`);
  const acceptReport = db.prepare(`
    UPDATE match_reports SET status = 'kabul', responded_by = @actorId, responded_at = @now
     WHERE id = @reportId AND match_id = @matchId AND status IN ('beklemede', 'itiraz')`);
  const invalidateOpenReports = db.prepare(`
    UPDATE match_reports SET status = 'gecersiz', responded_by = @actorId, responded_at = @now
     WHERE match_id = @matchId AND status IN ('beklemede', 'itiraz')`);
  const finishTournament = db.prepare(`
    UPDATE tournaments
       SET status = 'tamamlandi', champion_player_id = @winnerId, finished_at = @now
     WHERE guild_id = @guildId AND id = @tournamentId AND status = 'devam_ediyor'`);
  const updateChampion = db.prepare(`
    UPDATE tournaments SET champion_player_id = @winnerId
     WHERE guild_id = @guildId AND id = @tournamentId AND status = 'tamamlandi'`);

  /**
   * @param {string} guildId
   * @param {StartTournamentInput} input
   * @returns {SimpleResult & { matchIds?: Record<string, number> }}
   */
  function startTournamentTx(guildId, input) {
    const { tournamentId, actorId, seeds, matches } = input;
    const now = input.now ?? new Date().toISOString();

    // 1) Durum: yalnızca kayıt aşamasındaki turnuva başlar (çift tıklamada ikincisi burada durur).
    const previousStatus = repos.tournaments.findById(guildId, tournamentId)?.status ?? null;
    const started = repos.tournaments.transitionStatus(
      guildId,
      tournamentId,
      ['kayit_acik', 'kayit_kapali'],
      'devam_ediyor',
      now,
    );
    if (!started) return { ok: false, reason: 'durum_uygun_degil' };

    // 2) Seribaşları: tam olarak katılımcıların kendisi olmalı.
    const participantIds = new Set(selectParticipantIds.all(tournamentId).map((r) => r.playerId));
    if (participantIds.size < 2) throw new Error('Turnuva en az 2 katılımcıyla başlar');
    if (
      seeds.length !== participantIds.size ||
      !seeds.every((s) => participantIds.has(s.playerId))
    ) {
      throw new Error('Seribaşı listesi katılımcılarla uyuşmuyor');
    }
    for (const { playerId, seed } of seeds) updateSeed.run(seed, tournamentId, playerId);

    // 3) Ağaç: yapı ve oyuncular denetlenir; her katılımcı 1. turda tam bir kez yer alır.
    assertValidBracket(matches);
    const firstRoundPlayers = matches
      .filter((m) => m.round === 1)
      .flatMap((m) => [m.player1Id, m.player2Id])
      .filter((id) => id !== null);
    if (
      firstRoundPlayers.length !== participantIds.size ||
      new Set(firstRoundPlayers).size !== participantIds.size ||
      !firstRoundPlayers.every((id) => participantIds.has(id))
    ) {
      throw new Error('1. tur oyuncuları katılımcılarla uyuşmuyor');
    }

    // Sondan başa eklenir ki her maçın "sonraki maç" kimliği hazır olsun.
    const rounds = Math.max(...matches.map((m) => m.round));
    /** @type {Record<string, number>} "tur-sıra" → maç kimliği */
    const matchIds = {};
    const ordered = [...matches].sort((a, b) => b.round - a.round || a.position - b.position);
    for (const m of ordered) {
      const isFinal = m.round === rounds;
      const byeWinner = m.bye ? (m.player1Id ?? m.player2Id) : null;
      const id = insertMatch.run({
        tournamentId,
        guildId,
        round: m.round,
        position: m.position,
        player1Id: m.player1Id,
        player2Id: m.player2Id,
        winnerId: byeWinner,
        status: m.bye ? 'bay' : 'bekliyor',
        nextMatchId: isFinal ? null : matchIds[`${m.round + 1}-${Math.ceil(m.position / 2)}`],
        nextSlot: isFinal ? null : m.position % 2 === 1 ? 1 : 2,
        confirmedBy: m.bye ? actorId : null,
        confirmedAt: m.bye ? now : null,
      }).lastInsertRowid;
      matchIds[`${m.round}-${m.position}`] = Number(id);
    }

    // 4) Bay geçen oyuncular doğrudan 2. tura yazılır.
    for (const m of matches.filter((x) => x.bye)) {
      const nextId = matchIds[`2-${Math.ceil(m.position / 2)}`];
      const slot = m.position % 2 === 1 ? 1 : 2;
      placeInSlot[slot].run({ guildId, id: nextId, playerId: m.player1Id ?? m.player2Id });
    }

    // 5) Denetim kaydı
    repos.audit.log({
      guildId,
      actorId,
      action: 'turnuva_baslat',
      targetType: 'tournament',
      targetId: tournamentId,
      details: {
        from: previousStatus,
        to: 'devam_ediyor',
        participants: participantIds.size,
        matches: matches.length,
        rounds,
      },
    });

    return { ok: true, matchIds };
  }

  /**
   * @param {string} guildId
   * @param {ConfirmResultInput} input
   * @returns {SimpleResult & { tournamentFinished?: boolean, nextMatchId?: number | null }}
   */
  function confirmMatchResultTx(guildId, input) {
    const { matchId, winnerId, player1Score, player2Score, status, actorId } = input;
    const now = input.now ?? new Date().toISOString();

    const match = selectMatchForResult.get(guildId, matchId);
    if (!match) return { ok: false, reason: 'mac_bulunamadi' };
    if (match.player1Id === null || match.player2Id === null) {
      return { ok: false, reason: 'oyuncular_belli_degil' };
    }
    if (winnerId !== match.player1Id && winnerId !== match.player2Id) {
      throw new Error('Kazanan maçın oyuncularından biri olmalı');
    }
    const [winnerScore, loserScore] =
      winnerId === match.player1Id ? [player1Score, player2Score] : [player2Score, player1Score];
    if (!(winnerScore > loserScore && loserScore >= 0)) {
      throw new Error('Kazananın skoru kaybedenden büyük olmalı');
    }

    if (status === 'onaylandi') {
      if (!['bekliyor', 'bildirildi', 'itiraz'].includes(match.status)) {
        return { ok: false, reason: 'mac_zaten_sonuclandi' };
      }
      if (match.tournamentStatus !== 'devam_ediyor') {
        return { ok: false, reason: 'turnuva_devam_etmiyor' };
      }
    } else if (status === 'duzeltildi') {
      // Bildirilmiş/itirazlı maç da düzeltilebilir (yönetici itirazı kendi sonucuyla çözer):
      // bu ilk kesin sonuç sayılır, final ise turnuva tamamlanır.
      if (!['bildirildi', 'itiraz', 'onaylandi', 'duzeltildi'].includes(match.status)) {
        return { ok: false, reason: 'mac_sonuclanmamis' };
      }
      const allowed = FINAL_STATUSES.has(match.status)
        ? ['devam_ediyor', 'tamamlandi']
        : ['devam_ediyor'];
      if (!allowed.includes(match.tournamentStatus)) {
        return { ok: false, reason: 'turnuva_devam_etmiyor' };
      }
      if (match.nextMatchId !== null && match.nextStatus !== 'bekliyor') {
        return { ok: false, reason: 'sonraki_mac_basladi' };
      }
    } else {
      throw new Error(`Geçersiz sonuç durumu: "${status}"`);
    }

    // 1) Maç sonucu
    updateMatchResult.run({
      guildId,
      matchId,
      winnerId,
      player1Score,
      player2Score,
      status,
      actorId,
      now,
    });

    // 2) Bildirimler: kabul edilen işaretlenir, açık kalan diğerleri geçersiz sayılır.
    if ((input.reportId ?? null) !== null) {
      if (acceptReport.run({ reportId: input.reportId, matchId, actorId, now }).changes !== 1) {
        throw new Error('Kabul edilecek bildirim bulunamadı veya zaten yanıtlanmış');
      }
    }
    invalidateOpenReports.run({ matchId, actorId, now });

    // 3) Kazanan sonraki maça (düzeltmede eski kazananın yerine) ya da final ise şampiyonluk.
    let tournamentFinished = false;
    if (match.nextMatchId !== null) {
      const placed = placeInSlot[match.nextSlot].run({
        guildId,
        id: match.nextMatchId,
        playerId: winnerId,
      });
      if (placed.changes !== 1) throw new Error('Kazanan sonraki maça yazılamadı');
    } else if (!FINAL_STATUSES.has(match.status)) {
      if (
        finishTournament.run({ guildId, tournamentId: match.tournamentId, winnerId, now })
          .changes !== 1
      ) {
        throw new Error('Turnuva tamamlanamadı');
      }
      tournamentFinished = true;
    } else {
      updateChampion.run({ guildId, tournamentId: match.tournamentId, winnerId });
    }

    // 4) ELO (Faz 7): eloBefore güncel değerle uyuşmazsa hata → her şey geri alınır.
    for (const change of input.ratingChanges ?? []) {
      if (change.matchId !== matchId) throw new Error('ELO değişimi başka bir maça ait');
      repos.ratings.applyChange(guildId, change, now);
    }

    // 5) Denetim kaydı
    repos.audit.log({
      guildId,
      actorId,
      action: status === 'onaylandi' ? 'sonuc_onayla' : 'sonuc_duzelt',
      targetType: 'match',
      targetId: matchId,
      details: {
        winnerId,
        score: `${player1Score}-${player2Score}`,
        previousWinnerId: match.winnerId,
        reportId: input.reportId ?? null,
        reason: input.reason ?? null,
      },
    });

    // Turnuva bittiyse durum değişikliği turnuvanın kendisine de yazılır (Faz 5: her durum
    // değişikliği denetlenir).
    if (tournamentFinished) {
      repos.audit.log({
        guildId,
        actorId,
        action: 'turnuva_tamamla',
        targetType: 'tournament',
        targetId: match.tournamentId,
        details: { from: 'devam_ediyor', to: 'tamamlandi', championId: winnerId, matchId },
      });
    }

    return { ok: true, tournamentFinished, nextMatchId: match.nextMatchId };
  }

  /**
   * @param {LinkAccountInput} input
   * @returns {SimpleResult}
   */
  function linkAccountTx({ playerId, profile, now = new Date().toISOString() }) {
    const player = repos.players.findById(playerId);
    if (!player) return { ok: false, reason: 'oyuncu_yok' };
    if (player.osuUserId !== null) return { ok: false, reason: 'zaten_bagli' };
    // Doğrulanan hesap, kodun üretildiği hesapla aynı olmalı (arada yeni kod alınmış olabilir).
    if (player.verifyOsuUserId !== profile.osuUserId) {
      return { ok: false, reason: 'dogrulama_degisti' };
    }
    if (!repos.players.linkOsuAccount(playerId, profile, now)) {
      return { ok: false, reason: 'osu_hesabi_bagli' };
    }
    // Doğrulama kodu denetim kaydına YAZILMAZ.
    repos.audit.log({
      guildId: null,
      actorId: player.discordId,
      action: 'hesap_bagla',
      targetType: 'player',
      targetId: playerId,
      details: { osuUserId: profile.osuUserId, osuUsername: profile.username },
    });
    return { ok: true };
  }

  /**
   * @param {{ playerId: number }} input
   * @returns {SimpleResult & { osuUsername?: string, removedFrom?: { guildId: string, tournamentId: number }[] }}
   */
  function unlinkAccountTx({ playerId }) {
    const player = repos.players.findById(playerId);
    if (!player || player.osuUserId === null) return { ok: false, reason: 'bagli_degil' };
    if (repos.participants.countOngoingTournamentsOfPlayer(playerId) > 0) {
      return { ok: false, reason: 'devam_eden_turnuva' };
    }
    // Başlamamış turnuvalardaki kayıtlar silinir: bağlı hesabı olmayan oyuncu turnuvada kalmaz.
    const removedFrom = repos.participants.listUnstartedOfPlayer(playerId);
    for (const { guildId, tournamentId } of removedFrom) {
      repos.participants.remove(guildId, tournamentId, playerId);
    }
    repos.players.unlinkOsuAccount(playerId);
    repos.audit.log({
      guildId: null,
      actorId: player.discordId,
      action: 'hesap_kaldir',
      targetType: 'player',
      targetId: playerId,
      details: {
        osuUserId: player.osuUserId,
        osuUsername: player.osuUsername,
        removedFromTournaments: removedFrom.map((r) => r.tournamentId),
      },
    });
    return { ok: true, osuUsername: player.osuUsername, removedFrom };
  }

  /**
   * @param {string} guildId
   * @param {import('./repositories/tournamentRepository.js').NewTournament} data
   * @param {number} [maxActivePerCreator] Kişi başı bitmemiş turnuva sınırı
   * @returns {{ ok: true, tournamentId: number } | { ok: false, reason: 'ad_kullaniliyor' | 'aktif_turnuva_var' }}
   */
  function createTournamentTx(guildId, data, maxActivePerCreator = Infinity) {
    // Sınır aynı transaction'da kontrol edilir: art arda iki form gönderimi sınırı aşamaz.
    if (repos.tournaments.countActiveByCreator(guildId, data.createdBy) >= maxActivePerCreator) {
      return { ok: false, reason: 'aktif_turnuva_var' };
    }
    const tournamentId = repos.tournaments.create(guildId, data);
    if (tournamentId === null) return { ok: false, reason: 'ad_kullaniliyor' };
    repos.audit.log({
      guildId,
      actorId: data.createdBy,
      action: 'turnuva_olustur',
      targetType: 'tournament',
      targetId: tournamentId,
      details: {
        name: data.name,
        maxParticipants: data.maxParticipants,
        bestOf: data.bestOf ?? 1,
        rankMin: data.rankMin ?? null,
        rankMax: data.rankMax ?? null,
      },
    });
    return { ok: true, tournamentId };
  }

  const selectMatchForReport = db.prepare(`
    SELECT m.status, m.player1_id AS player1Id, m.player2_id AS player2Id,
           t.status AS tournamentStatus
      FROM matches m
      JOIN tournaments t ON t.id = m.tournament_id
     WHERE m.guild_id = ? AND m.id = ?`);

  /**
   * @param {string} guildId
   * @param {ReportResultInput} input
   * @returns {{ ok: true, reportId: number } | { ok: false, reason: 'mac_bulunamadi' | 'turnuva_devam_etmiyor' | 'oyuncular_belli_degil' | 'durum_uygun_degil' }}
   */
  function reportMatchResultTx(guildId, input) {
    const { matchId, reporterDiscordId, winnerId, winnerScore, loserScore } = input;
    const now = input.now ?? new Date().toISOString();
    const match = selectMatchForReport.get(guildId, matchId);
    if (!match) return { ok: false, reason: 'mac_bulunamadi' };
    if (match.tournamentStatus !== 'devam_ediyor')
      return { ok: false, reason: 'turnuva_devam_etmiyor' };
    if (match.player1Id === null || match.player2Id === null) {
      return { ok: false, reason: 'oyuncular_belli_degil' };
    }
    if (!repos.matches.transitionStatus(guildId, matchId, ['bekliyor'], 'bildirildi')) {
      return { ok: false, reason: 'durum_uygun_degil' };
    }
    const reportId = repos.matchReports.create(
      guildId,
      { matchId, reporterDiscordId, winnerId, winnerScore, loserScore },
      now,
    );
    if (reportId === null) throw new Error('Kazanan maçın oyuncularından biri olmalı');
    repos.audit.log({
      guildId,
      actorId: reporterDiscordId,
      action: 'sonuc_bildir',
      targetType: 'match',
      targetId: matchId,
      details: { reportId, winnerId, score: `${winnerScore}-${loserScore}` },
    });
    return { ok: true, reportId };
  }

  /**
   * @param {string} guildId
   * @param {DisputeInput} input
   * @returns {{ ok: true, counterReportId: number | null } | { ok: false, reason: 'durum_degisti' }}
   */
  function disputeMatchResultTx(guildId, { matchId, reportId, actorId, counter = null, now }) {
    const at = now ?? new Date().toISOString();
    const report = repos.matchReports.findById(guildId, reportId);
    if (!report || report.matchId !== matchId || report.status !== 'beklemede') {
      return { ok: false, reason: 'durum_degisti' };
    }
    if (!repos.matches.transitionStatus(guildId, matchId, ['bildirildi'], 'itiraz')) {
      return { ok: false, reason: 'durum_degisti' };
    }
    repos.matchReports.setStatus(guildId, reportId, ['beklemede'], 'itiraz', actorId, at);
    let counterReportId = null;
    if (counter) {
      counterReportId = repos.matchReports.create(guildId, { matchId, ...counter }, at);
      if (counterReportId === null) throw new Error('Kazanan maçın oyuncularından biri olmalı');
      repos.matchReports.setStatus(guildId, counterReportId, ['beklemede'], 'itiraz', actorId, at);
    }
    repos.audit.log({
      guildId,
      actorId,
      action: 'sonuc_itiraz',
      targetType: 'match',
      targetId: matchId,
      details: {
        reportId,
        counterReportId,
        counterScore: counter ? `${counter.winnerScore}-${counter.loserScore}` : null,
        counterWinnerId: counter?.winnerId ?? null,
      },
    });
    return { ok: true, counterReportId };
  }

  const reportMatchResult = db.transaction(reportMatchResultTx);
  const disputeMatchResult = db.transaction(disputeMatchResultTx);
  const startTournament = db.transaction(startTournamentTx);
  const confirmMatchResult = db.transaction(confirmMatchResultTx);
  const linkAccount = db.transaction(linkAccountTx);
  const unlinkAccount = db.transaction(unlinkAccountTx);
  /**
   * @param {string} guildId
   * @param {TransitionInput} input
   * @returns {{ ok: true } | { ok: false, reason: 'durum_degisti' }}
   */
  function transitionTournamentTx(guildId, { tournamentId, from, to, actorId, action, details }) {
    if (!repos.tournaments.transitionStatus(guildId, tournamentId, from, to)) {
      return { ok: false, reason: 'durum_degisti' };
    }
    repos.audit.log({
      guildId,
      actorId,
      action,
      targetType: 'tournament',
      targetId: tournamentId,
      details: { from, to, ...details },
    });
    return { ok: true };
  }

  /**
   * @param {string} guildId
   * @param {{ tournamentId: number, actorId: string, reason: string, now?: string }} input
   * @returns {{ ok: true, from: string } | { ok: false, reason: 'iptal_edilemez' }}
   */
  function cancelTournamentTx(guildId, { tournamentId, actorId, reason, now }) {
    const before = repos.tournaments.findById(guildId, tournamentId);
    if (!before || !repos.tournaments.cancel(guildId, tournamentId, reason, now)) {
      return { ok: false, reason: 'iptal_edilemez' };
    }
    repos.audit.log({
      guildId,
      actorId,
      action: 'turnuva_iptal',
      targetType: 'tournament',
      targetId: tournamentId,
      details: { from: before.status, to: 'iptal', reason },
    });
    return { ok: true, from: before.status };
  }

  const createTournament = db.transaction(createTournamentTx);
  const cancelTournament = db.transaction(cancelTournamentTx);
  const transitionTournament = db.transaction(transitionTournamentTx);

  return {
    /**
     * Turnuvayı başlatır: durum → devam_ediyor, seribaşları, tüm ağaç, bay geçişleri, denetim kaydı.
     * @param {string} guildId
     * @param {StartTournamentInput} input
     */
    startTournament(guildId, input) {
      return startTournament.immediate(guildId, input);
    },

    /**
     * Maç sonucunu kesinleştirir veya düzeltir: sonuç, bildirimler, kazananın sonraki maça
     * geçmesi (final ise turnuvanın tamamlanması), ELO ve denetim kaydı.
     * Düzeltme yalnızca kazananın sonraki maçı hâlâ `bekliyor` ise yapılabilir.
     * @param {string} guildId
     * @param {ConfirmResultInput} input
     */
    confirmMatchResult(guildId, input) {
      return confirmMatchResult.immediate(guildId, input);
    },

    /**
     * Oyuncunun sonuç bildirimi: maç `bekliyor → bildirildi`, bildirim kaydı ve denetim kaydı.
     * Kimin bildirebileceği ve skorun BO'ya uygunluğu servis katmanında kontrol edilir.
     * Başarısızlık nedenleri: `mac_bulunamadi`, `turnuva_devam_etmiyor`, `oyuncular_belli_degil`,
     * `durum_uygun_degil` (maç artık `bekliyor` değil: ör. rakip aynı anda bildirdi).
     * @param {string} guildId
     * @param {ReportResultInput} input
     */
    reportMatchResult(guildId, input) {
      return reportMatchResult.immediate(guildId, input);
    },

    /**
     * Rakibin itirazı: bildirim ve maç `itiraz` olur (ters bildirim varsa o da kaydedilir),
     * denetim kaydı yazılır. Turnuva yöneticisi sonra `/sonuc bildir` veya `/sonuc duzelt` ile çözer.
     * Başarısızlık nedeni: `durum_degisti` (bildirim artık beklemede değil).
     * @param {string} guildId
     * @param {DisputeInput} input
     */
    disputeMatchResult(guildId, input) {
      return disputeMatchResult.immediate(guildId, input);
    },

    /**
     * Doğrulanmış osu! hesabını bağlar ve denetim kaydı yazar (sunucudan bağımsız işlem).
     * Başarısızlık nedenleri: `oyuncu_yok`, `zaten_bagli`, `dogrulama_degisti`,
     * `osu_hesabi_bagli` (bu osu! hesabı başka bir Discord hesabına bağlı).
     * @param {LinkAccountInput} input
     * @returns {SimpleResult}
     */
    linkAccount(input) {
      return linkAccount.immediate(input);
    },

    /**
     * osu! bağlantısını kaldırır ve denetim kaydı yazar. ELO ve maç geçmişi korunur.
     * Devam eden (`devam_ediyor`) bir turnuvada oyuncuysa kaldırılmaz. Başlamamış
     * (`kayit_acik`, `kayit_kapali`) turnuvalardaki kayıtları silinir (`removedFrom`).
     * Başarısızlık nedenleri: `bagli_degil`, `devam_eden_turnuva`.
     * @param {{ playerId: number }} input
     * @returns {SimpleResult & { osuUsername?: string, removedFrom?: { guildId: string, tournamentId: number }[] }}
     */
    unlinkAccount(input) {
      return unlinkAccount.immediate(input);
    },

    /**
     * Turnuvayı `kayit_acik` durumunda oluşturur ve denetim kaydı yazar.
     * Girdi servis katmanında doğrulanmış olmalıdır.
     * Başarısızlık nedeni: `ad_kullaniliyor` (sunucuda aynı adla aktif turnuva var).
     * @param {string} guildId
     * @param {import('./repositories/tournamentRepository.js').NewTournament} data
     * @returns {{ ok: true, tournamentId: number } | { ok: false, reason: 'ad_kullaniliyor' }}
     */
    createTournament(guildId, data, maxActivePerCreator) {
      return createTournament.immediate(guildId, data, maxActivePerCreator);
    },

    /**
     * Turnuvanın durumunu değiştirir ve denetim kaydı yazar. Durum yalnızca hâlâ `from` ise
     * değişir (aynı anda iki istek gelirse yalnızca biri başarılı olur). Geçişin kurallara uygun
     * olduğu (`canTransition`) servis katmanında kontrol edilir.
     * Başarısızlık nedeni: `durum_degisti` (turnuva yok veya durumu artık `from` değil).
     * @param {string} guildId
     * @param {TransitionInput} input
     * @returns {{ ok: true } | { ok: false, reason: 'durum_degisti' }}
     */
    transitionTournament(guildId, input) {
      return transitionTournament.immediate(guildId, input);
    },

    /**
     * Bitmemiş turnuvayı iptal eder (sebep saklanır) ve denetim kaydı yazar. Katılımcı kayıtları,
     * oynanmış maçlar ve ELO değişiklikleri korunur.
     * Başarısızlık nedeni: `iptal_edilemez` (turnuva yok, zaten bitmiş veya iptal edilmiş).
     * @param {string} guildId
     * @param {{ tournamentId: number, actorId: string, reason: string, now?: string }} input
     * @returns {{ ok: true, from: string } | { ok: false, reason: 'iptal_edilemez' }}
     */
    cancelTournament(guildId, input) {
      return cancelTournament.immediate(guildId, input);
    },
  };
}
