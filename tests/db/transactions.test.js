import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer } from '../helpers/fixtures.js';

const ORGANIZER = '100000000000000001';
const T0 = '2026-12-16T10:00:00.000Z';
const T1 = '2026-12-16T11:00:00.000Z';
const T2 = '2026-12-16T12:00:00.000Z';

let t, repos;
beforeEach(() => {
  t = createTestDb();
  repos = t.repos;
});
afterEach(() => t.close());

/** n katılımcılı, kayıt aşamasında bir turnuva. */
function openTournament(n) {
  const players = Array.from({ length: n }, (_, i) => linkedPlayer(t, i + 1));
  const tournamentId = repos.tournaments.create(GUILD_A, {
    name: 'Kupa',
    maxParticipants: 8,
    bestOf: 3,
    createdBy: ORGANIZER,
  });
  for (const p of players) repos.participants.add(GUILD_A, tournamentId, p.id, p.osuRank, T0);
  return { tournamentId, players };
}

/** 4 oyuncu: (p1–p4), (p2–p3), final. */
function fourPlayerInput(tournamentId, [p1, p2, p3, p4]) {
  return {
    tournamentId,
    actorId: ORGANIZER,
    seeds: [p1, p2, p3, p4].map((p, i) => ({ playerId: p.id, seed: i + 1 })),
    matches: [
      { round: 1, position: 1, player1Id: p1.id, player2Id: p4.id },
      { round: 1, position: 2, player1Id: p2.id, player2Id: p3.id },
      { round: 2, position: 1, player1Id: null, player2Id: null },
    ],
    now: T1,
  };
}

const tournamentStatus = (id) => repos.tournaments.findById(GUILD_A, id).status;
const matchCount = () => t.db.prepare('SELECT COUNT(*) AS n FROM matches').get().n;
const auditActions = () =>
  t.db
    .prepare('SELECT action FROM audit_log ORDER BY id')
    .all()
    .map((r) => r.action);

describe('startTournament', () => {
  it('durumu, seribaşlarını, ağacı ve denetim kaydını birlikte yazar', () => {
    const { tournamentId, players } = openTournament(4);
    const [p1, p2, p3, p4] = players;
    const result = repos.transactions.startTournament(
      GUILD_A,
      fourPlayerInput(tournamentId, players),
    );

    expect(result.ok).toBe(true);
    expect(repos.tournaments.findById(GUILD_A, tournamentId)).toMatchObject({
      status: 'devam_ediyor',
      startedAt: T1,
    });
    expect(
      repos.participants.listPage(GUILD_A, tournamentId).items.map((r) => [r.playerId, r.seed]),
    ).toEqual([
      [p1.id, 1],
      [p2.id, 2],
      [p3.id, 3],
      [p4.id, 4],
    ]);

    const [m1, m2, final] = repos.matches.listByTournament(GUILD_A, tournamentId);
    expect(m1).toMatchObject({ round: 1, position: 1, player1Id: p1.id, player2Id: p4.id });
    expect(m1).toMatchObject({ nextMatchId: final.id, nextSlot: 1, status: 'bekliyor' });
    expect(m2).toMatchObject({ nextMatchId: final.id, nextSlot: 2 });
    expect(final).toMatchObject({ round: 2, nextMatchId: null, player1Id: null });
    expect(result.matchIds).toEqual({ '1-1': m1.id, '1-2': m2.id, '2-1': final.id });
    expect(auditActions()).toEqual(['turnuva_baslat']);
  });

  it('bay geçen oyuncuyu doğrudan 2. tura yazar', () => {
    const { tournamentId, players } = openTournament(3);
    const [p1, p2, p3] = players;
    repos.transactions.startTournament(GUILD_A, {
      tournamentId,
      actorId: ORGANIZER,
      seeds: players.map((p, i) => ({ playerId: p.id, seed: i + 1 })),
      matches: [
        { round: 1, position: 1, player1Id: p1.id, player2Id: null, bye: true },
        { round: 1, position: 2, player1Id: p2.id, player2Id: p3.id },
        { round: 2, position: 1, player1Id: null, player2Id: null },
      ],
      now: T1,
    });

    const [bye, , final] = repos.matches.listByTournament(GUILD_A, tournamentId);
    expect(bye).toMatchObject({ status: 'bay', winnerId: p1.id, confirmedAt: T1 });
    expect(final).toMatchObject({ player1Id: p1.id, player2Id: null, status: 'bekliyor' });
  });

  it('ikinci kez başlatılamaz (çift tıklama)', () => {
    const { tournamentId, players } = openTournament(4);
    const input = fourPlayerInput(tournamentId, players);
    expect(repos.transactions.startTournament(GUILD_A, input).ok).toBe(true);
    expect(repos.transactions.startTournament(GUILD_A, input)).toEqual({
      ok: false,
      reason: 'durum_uygun_degil',
    });
    expect(matchCount()).toBe(3);
  });

  it('başka sunucudan başlatılamaz', () => {
    const { tournamentId, players } = openTournament(4);
    expect(
      repos.transactions.startTournament(GUILD_B, fourPlayerInput(tournamentId, players)).ok,
    ).toBe(false);
    expect(tournamentStatus(tournamentId)).toBe('kayit_acik');
  });

  it('ağaç tutarsızsa hiçbir şey kalmaz (durum, seribaşı, maç geri alınır)', () => {
    const { tournamentId, players } = openTournament(4);
    const input = fourPlayerInput(tournamentId, players);
    input.matches = input.matches.slice(0, 2); // final yok ve sıralar 1, 3 → tutarsız ağaç
    input.matches[1] = { ...input.matches[1], position: 3 };

    expect(() => repos.transactions.startTournament(GUILD_A, input)).toThrow(/tutarsız/);
    expect(tournamentStatus(tournamentId)).toBe('kayit_acik');
    expect(
      repos.participants.listPage(GUILD_A, tournamentId).items.every((r) => r.seed === null),
    ).toBe(true);
    expect(matchCount()).toBe(0);
    expect(auditActions()).toEqual([]);
  });

  it('katılımcı olmayan oyuncu ağaca konamaz', () => {
    const { tournamentId, players } = openTournament(4);
    const outsider = linkedPlayer(t, 9);
    const input = fourPlayerInput(tournamentId, players);
    input.matches[0] = { ...input.matches[0], player2Id: outsider.id };

    expect(() => repos.transactions.startTournament(GUILD_A, input)).toThrow(/uyuşmuyor/);
    expect(tournamentStatus(tournamentId)).toBe('kayit_acik');
    expect(matchCount()).toBe(0);
  });
});

describe('confirmMatchResult', () => {
  /** Başlamış 4 oyunculu turnuva. */
  function started() {
    const { tournamentId, players } = openTournament(4);
    repos.transactions.startTournament(GUILD_A, fourPlayerInput(tournamentId, players));
    const [m1, m2, final] = repos.matches.listByTournament(GUILD_A, tournamentId);
    const [p1, p2, p3, p4] = players;
    return { tournamentId, p1, p2, p3, p4, m1: m1.id, m2: m2.id, final: final.id };
  }

  const confirm = (input) =>
    repos.transactions.confirmMatchResult(GUILD_A, {
      status: 'onaylandi',
      actorId: ORGANIZER,
      now: T2,
      ...input,
    });

  it('sonucu yazar, bildirimi kabul eder ve kazananı sonraki maça geçirir', () => {
    const s = started();
    const reportId = repos.matchReports.create(GUILD_A, {
      matchId: s.m1,
      reporterDiscordId: s.p1.discordId,
      winnerId: s.p1.id,
      winnerScore: 2,
      loserScore: 1,
    });

    const result = confirm({
      matchId: s.m1,
      winnerId: s.p1.id,
      player1Score: 2,
      player2Score: 1,
      reportId,
      actorId: s.p4.discordId,
    });

    expect(result).toEqual({ ok: true, tournamentFinished: false, nextMatchId: s.final });
    expect(repos.matches.findById(GUILD_A, s.m1)).toMatchObject({
      status: 'onaylandi',
      winnerId: s.p1.id,
      player1Score: 2,
      player2Score: 1,
      confirmedBy: s.p4.discordId,
      confirmedAt: T2,
    });
    expect(repos.matches.findById(GUILD_A, s.final).player1Id).toBe(s.p1.id);
    expect(repos.matchReports.listByMatch(GUILD_A, s.m1)[0].status).toBe('kabul');
    expect(auditActions()).toEqual(['turnuva_baslat', 'sonuc_onayla']);
  });

  it('final sonuçlanınca turnuva tamamlanır ve şampiyon yazılır', () => {
    const s = started();
    confirm({ matchId: s.m1, winnerId: s.p1.id, player1Score: 2, player2Score: 0 });
    confirm({ matchId: s.m2, winnerId: s.p3.id, player1Score: 1, player2Score: 2 });
    const result = confirm({
      matchId: s.final,
      winnerId: s.p3.id,
      player1Score: 0,
      player2Score: 2,
    });

    expect(result).toMatchObject({ ok: true, tournamentFinished: true, nextMatchId: null });
    expect(repos.tournaments.findById(GUILD_A, s.tournamentId)).toMatchObject({
      status: 'tamamlandi',
      championPlayerId: s.p3.id,
      finishedAt: T2,
    });
    const finished = t.db
      .prepare(
        "SELECT target_type, target_id, details FROM audit_log WHERE action = 'turnuva_tamamla'",
      )
      .all();
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ target_type: 'tournament', target_id: s.tournamentId });
    expect(JSON.parse(finished[0].details)).toEqual({
      from: 'devam_ediyor',
      to: 'tamamlandi',
      championId: s.p3.id,
      matchId: s.final,
    });
  });

  it('ELO değişimlerini aynı işlemde kaydeder', () => {
    const s = started();
    confirm({
      matchId: s.m1,
      winnerId: s.p1.id,
      player1Score: 2,
      player2Score: 0,
      ratingChanges: [
        {
          playerId: s.p1.id,
          mode: '1v1',
          matchId: s.m1,
          eloBefore: 1000,
          eloAfter: 1016,
          reason: 'mac',
          outcome: 'win',
        },
        {
          playerId: s.p4.id,
          mode: '1v1',
          matchId: s.m1,
          eloBefore: 1000,
          eloAfter: 984,
          reason: 'mac',
          outcome: 'loss',
        },
      ],
    });
    expect(repos.ratings.getOrDefault(GUILD_A, s.p1.id).elo).toBe(1016);
    expect(repos.ratings.getOrDefault(GUILD_A, s.p4.id).elo).toBe(984);
  });

  it('ELO adımı başarısız olursa maç sonucu da geri alınır', () => {
    const s = started();
    expect(() =>
      confirm({
        matchId: s.m1,
        winnerId: s.p1.id,
        player1Score: 2,
        player2Score: 0,
        ratingChanges: [
          {
            playerId: s.p1.id,
            mode: '1v1',
            matchId: s.m1,
            eloBefore: 1234,
            eloAfter: 1250,
            reason: 'mac',
            outcome: 'win',
          },
        ],
      }),
    ).toThrow(/uyuşmazlığı/);

    expect(repos.matches.findById(GUILD_A, s.m1)).toMatchObject({
      status: 'bekliyor',
      winnerId: null,
    });
    expect(repos.matches.findById(GUILD_A, s.final).player1Id).toBeNull();
    expect(auditActions()).toEqual(['turnuva_baslat']);
  });

  it('sonuçlanmış maç ikinci kez onaylanamaz', () => {
    const s = started();
    confirm({ matchId: s.m1, winnerId: s.p1.id, player1Score: 2, player2Score: 0 });
    expect(confirm({ matchId: s.m1, winnerId: s.p4.id, player1Score: 0, player2Score: 2 })).toEqual(
      {
        ok: false,
        reason: 'mac_zaten_sonuclandi',
      },
    );
  });

  it('oyuncuları belli olmayan maç onaylanamaz; başka sunucudan maç bulunamaz', () => {
    const s = started();
    expect(
      confirm({ matchId: s.final, winnerId: s.p1.id, player1Score: 2, player2Score: 0 }),
    ).toMatchObject({ ok: false, reason: 'oyuncular_belli_degil' });
    expect(
      repos.transactions.confirmMatchResult(GUILD_B, {
        matchId: s.m1,
        winnerId: s.p1.id,
        player1Score: 2,
        player2Score: 0,
        status: 'onaylandi',
        actorId: ORGANIZER,
      }),
    ).toEqual({ ok: false, reason: 'mac_bulunamadi' });
  });

  it('iptal edilmiş turnuvada sonuç onaylanamaz', () => {
    const s = started();
    repos.tournaments.cancel(GUILD_A, s.tournamentId, null, T2);
    expect(confirm({ matchId: s.m1, winnerId: s.p1.id, player1Score: 2, player2Score: 0 })).toEqual(
      { ok: false, reason: 'turnuva_devam_etmiyor' },
    );
  });

  it('kazanan skoru küçükse veya kazanan maçın oyuncusu değilse hata verir', () => {
    const s = started();
    expect(() =>
      confirm({ matchId: s.m1, winnerId: s.p1.id, player1Score: 1, player2Score: 2 }),
    ).toThrow(/skoru/);
    expect(() =>
      confirm({ matchId: s.m1, winnerId: s.p2.id, player1Score: 2, player2Score: 0 }),
    ).toThrow(/oyuncularından/);
    expect(repos.matches.findById(GUILD_A, s.m1).status).toBe('bekliyor');
  });

  it('düzeltme: yeni kazanan sonraki maçta eskisinin yerini alır', () => {
    const s = started();
    confirm({ matchId: s.m1, winnerId: s.p1.id, player1Score: 2, player2Score: 1 });
    const result = confirm({
      matchId: s.m1,
      winnerId: s.p4.id,
      player1Score: 1,
      player2Score: 2,
      status: 'duzeltildi',
      reason: 'Skor yanlış girilmiş',
    });

    expect(result.ok).toBe(true);
    expect(repos.matches.findById(GUILD_A, s.m1)).toMatchObject({
      status: 'duzeltildi',
      winnerId: s.p4.id,
    });
    expect(repos.matches.findById(GUILD_A, s.final).player1Id).toBe(s.p4.id);
    expect(auditActions().at(-1)).toBe('sonuc_duzelt');
  });

  it('düzeltme: sonraki maç başladıysa reddedilir', () => {
    const s = started();
    confirm({ matchId: s.m1, winnerId: s.p1.id, player1Score: 2, player2Score: 0 });
    confirm({ matchId: s.m2, winnerId: s.p2.id, player1Score: 2, player2Score: 0 });
    repos.matches.transitionStatus(GUILD_A, s.final, ['bekliyor'], 'bildirildi');

    expect(
      confirm({
        matchId: s.m1,
        winnerId: s.p4.id,
        player1Score: 0,
        player2Score: 2,
        status: 'duzeltildi',
      }),
    ).toEqual({ ok: false, reason: 'sonraki_mac_basladi' });
    expect(repos.matches.findById(GUILD_A, s.final).player1Id).toBe(s.p1.id);
  });

  it('düzeltme: final düzeltilirse şampiyon değişir', () => {
    const s = started();
    confirm({ matchId: s.m1, winnerId: s.p1.id, player1Score: 2, player2Score: 0 });
    confirm({ matchId: s.m2, winnerId: s.p2.id, player1Score: 2, player2Score: 0 });
    confirm({ matchId: s.final, winnerId: s.p1.id, player1Score: 2, player2Score: 0 });
    confirm({
      matchId: s.final,
      winnerId: s.p2.id,
      player1Score: 0,
      player2Score: 2,
      status: 'duzeltildi',
    });

    expect(repos.tournaments.findById(GUILD_A, s.tournamentId)).toMatchObject({
      status: 'tamamlandi',
      championPlayerId: s.p2.id,
    });
  });

  it('sonuçlanmamış maç düzeltilemez', () => {
    const s = started();
    expect(
      confirm({
        matchId: s.m1,
        winnerId: s.p1.id,
        player1Score: 2,
        player2Score: 0,
        status: 'duzeltildi',
      }),
    ).toEqual({ ok: false, reason: 'mac_sonuclanmamis' });
  });
});

describe('reportMatchResult / disputeMatchResult', () => {
  function started() {
    const { tournamentId, players } = openTournament(4);
    repos.transactions.startTournament(GUILD_A, fourPlayerInput(tournamentId, players));
    const [m1, , final] = repos.matches.listByTournament(GUILD_A, tournamentId);
    const [p1, , , p4] = players;
    return { tournamentId, p1, p4, m1: m1.id, final: final.id };
  }
  const auditActions = () =>
    t.db
      .prepare('SELECT action FROM audit_log ORDER BY id')
      .all()
      .map((r) => r.action);

  it('bildirim: maç bildirildi, bildirim kaydı ve denetim kaydı tek işlemde', () => {
    const s = started();
    const result = repos.transactions.reportMatchResult(GUILD_A, {
      matchId: s.m1,
      reporterDiscordId: s.p1.discordId,
      winnerId: s.p1.id,
      winnerScore: 2,
      loserScore: 1,
      now: T1,
    });
    expect(result.ok).toBe(true);
    expect(repos.matches.findById(GUILD_A, s.m1).status).toBe('bildirildi');
    expect(repos.matchReports.findById(GUILD_A, result.reportId)).toMatchObject({
      status: 'beklemede',
      winnerId: s.p1.id,
      createdAt: T1,
    });
    expect(auditActions().at(-1)).toBe('sonuc_bildir');
  });

  it('bildirim: maç bekliyor değilse, oyuncular belli değilse veya başka sunucudaysa yazılmaz', () => {
    const s = started();
    const input = {
      matchId: s.m1,
      reporterDiscordId: s.p1.discordId,
      winnerId: s.p1.id,
      winnerScore: 2,
      loserScore: 0,
    };
    expect(repos.transactions.reportMatchResult(GUILD_A, input).ok).toBe(true);
    expect(repos.transactions.reportMatchResult(GUILD_A, input)).toEqual({
      ok: false,
      reason: 'durum_uygun_degil',
    });
    expect(repos.transactions.reportMatchResult(GUILD_B, input)).toEqual({
      ok: false,
      reason: 'mac_bulunamadi',
    });
    expect(repos.transactions.reportMatchResult(GUILD_A, { ...input, matchId: s.final })).toEqual({
      ok: false,
      reason: 'oyuncular_belli_degil',
    });
    expect(repos.matchReports.listByMatch(GUILD_A, s.m1)).toHaveLength(1);
  });

  it('bildirim: kazanan maçın oyuncusu değilse hiçbir şey kalmaz', () => {
    const s = started();
    const outsider = linkedPlayer(t, 9);
    expect(() =>
      repos.transactions.reportMatchResult(GUILD_A, {
        matchId: s.m1,
        reporterDiscordId: s.p1.discordId,
        winnerId: outsider.id,
        winnerScore: 2,
        loserScore: 0,
      }),
    ).toThrow();
    expect(repos.matches.findById(GUILD_A, s.m1).status).toBe('bekliyor');
  });

  it('itiraz: bildirim ve maç itiraz, ters bildirim kaydedilir; ikinci itiraz işlem yapmaz', () => {
    const s = started();
    const { reportId } = repos.transactions.reportMatchResult(GUILD_A, {
      matchId: s.m1,
      reporterDiscordId: s.p1.discordId,
      winnerId: s.p1.id,
      winnerScore: 2,
      loserScore: 0,
    });
    const input = {
      matchId: s.m1,
      reportId,
      actorId: s.p4.discordId,
      counter: {
        reporterDiscordId: s.p4.discordId,
        winnerId: s.p4.id,
        winnerScore: 2,
        loserScore: 1,
      },
      now: T2,
    };
    const result = repos.transactions.disputeMatchResult(GUILD_A, input);
    expect(result.ok).toBe(true);
    expect(repos.matches.findById(GUILD_A, s.m1).status).toBe('itiraz');
    expect(repos.matchReports.listByMatch(GUILD_A, s.m1).map((r) => r.status)).toEqual([
      'itiraz',
      'itiraz',
    ]);
    expect(auditActions().at(-1)).toBe('sonuc_itiraz');
    expect(repos.transactions.disputeMatchResult(GUILD_A, input)).toEqual({
      ok: false,
      reason: 'durum_degisti',
    });
  });

  it('itirazlı maç düzeltilirse ilk kesin sonuç olur; final ise turnuva tamamlanır', () => {
    const s = started();
    const { reportId } = repos.transactions.reportMatchResult(GUILD_A, {
      matchId: s.m1,
      reporterDiscordId: s.p1.discordId,
      winnerId: s.p1.id,
      winnerScore: 2,
      loserScore: 0,
    });
    repos.transactions.disputeMatchResult(GUILD_A, {
      matchId: s.m1,
      reportId,
      actorId: s.p4.discordId,
    });
    const result = repos.transactions.confirmMatchResult(GUILD_A, {
      matchId: s.m1,
      winnerId: s.p4.id,
      player1Score: 0,
      player2Score: 2,
      status: 'duzeltildi',
      actorId: ORGANIZER,
      reason: 'itiraz çözüldü',
    });
    expect(result).toMatchObject({ ok: true, tournamentFinished: false });
    expect(repos.matches.findById(GUILD_A, s.m1).status).toBe('duzeltildi');
    expect(repos.matches.findById(GUILD_A, s.final).player1Id).toBe(s.p4.id);
  });
});

describe('linkAccount', () => {
  const PROFILE = {
    osuUserId: 7562902,
    username: 'mrekk',
    countryCode: 'AU',
    rank: 1,
    pp: 30000,
    avatarUrl: null,
  };

  /** Doğrulama kodu almış, henüz bağlanmamış oyuncu. */
  function pendingPlayer(discordId = '300000000000000001', osuUserId = PROFILE.osuUserId) {
    const p = repos.players.getOrCreate(discordId);
    repos.players.setVerification(p.id, { code: 'LUMIA-ABC234', osuUserId, expiresAt: T1 });
    return p;
  }
  const auditRows = () =>
    t.db.prepare('SELECT guild_id, actor_discord_id, action, details FROM audit_log').all();

  it('hesabı bağlar, doğrulamayı temizler ve kodsuz denetim kaydı yazar', () => {
    const p = pendingPlayer();
    expect(repos.transactions.linkAccount({ playerId: p.id, profile: PROFILE, now: T0 })).toEqual({
      ok: true,
    });

    const linked = repos.players.findById(p.id);
    expect(linked).toMatchObject({ osuUserId: 7562902, osuUsername: 'mrekk', verifyCode: null });
    const [row] = auditRows();
    expect(row).toMatchObject({
      guild_id: null,
      actor_discord_id: p.discordId,
      action: 'hesap_bagla',
    });
    expect(row.details).not.toContain('LUMIA-');
  });

  it('osu! hesabı başka Discord hesabına bağlıysa reddeder, hiçbir şey yazmaz', () => {
    const first = pendingPlayer('300000000000000001');
    repos.transactions.linkAccount({ playerId: first.id, profile: PROFILE });
    const second = pendingPlayer('300000000000000002');

    expect(repos.transactions.linkAccount({ playerId: second.id, profile: PROFILE })).toEqual({
      ok: false,
      reason: 'osu_hesabi_bagli',
    });
    expect(repos.players.findById(second.id).osuUserId).toBeNull();
    expect(auditRows()).toHaveLength(1);
  });

  it('kod başka bir osu! hesabı için üretildiyse reddeder', () => {
    const p = pendingPlayer('300000000000000001', 999);
    expect(repos.transactions.linkAccount({ playerId: p.id, profile: PROFILE })).toEqual({
      ok: false,
      reason: 'dogrulama_degisti',
    });
  });

  it('zaten bağlı oyuncuyu ve olmayan oyuncuyu reddeder', () => {
    const p = pendingPlayer();
    repos.transactions.linkAccount({ playerId: p.id, profile: PROFILE });
    expect(repos.transactions.linkAccount({ playerId: p.id, profile: PROFILE }).reason).toBe(
      'zaten_bagli',
    );
    expect(repos.transactions.linkAccount({ playerId: 9999, profile: PROFILE }).reason).toBe(
      'oyuncu_yok',
    );
  });
});

describe('unlinkAccount', () => {
  const auditActions = () =>
    t.db
      .prepare('SELECT action FROM audit_log')
      .all()
      .map((r) => r.action);

  it('bağlantıyı kaldırır, ELO geçmişini korur, denetim kaydı yazar', () => {
    const p = linkedPlayer(t, 1);
    expect(repos.transactions.unlinkAccount({ playerId: p.id })).toEqual({
      ok: true,
      osuUsername: 'oyuncu1',
      removedFrom: [],
    });
    expect(repos.players.findById(p.id).osuUserId).toBeNull();
    expect(auditActions()).toEqual(['hesap_kaldir']);
  });

  it('başlamamış turnuvalardaki kayıtları (tüm sunucularda) siler, bitmişlere dokunmaz', () => {
    const p = linkedPlayer(t, 1);
    const make = (guildId, name) =>
      repos.tournaments.create(guildId, { name, maxParticipants: 8, createdBy: ORGANIZER });
    const open = make(GUILD_A, 'Açık');
    const closed = make(GUILD_A, 'Kapalı');
    const otherGuild = make(GUILD_B, 'Başka');
    const finished = make(GUILD_A, 'Bitti');
    for (const [guildId, id] of [
      [GUILD_A, open],
      [GUILD_A, closed],
      [GUILD_B, otherGuild],
      [GUILD_A, finished],
    ]) {
      repos.participants.add(guildId, id, p.id, 1, T0);
    }
    repos.tournaments.transitionStatus(GUILD_A, closed, 'kayit_acik', 'kayit_kapali');
    repos.tournaments.transitionStatus(GUILD_A, finished, 'kayit_acik', 'iptal');

    const result = repos.transactions.unlinkAccount({ playerId: p.id });
    expect(result.removedFrom).toEqual([
      { guildId: GUILD_A, tournamentId: open },
      { guildId: GUILD_A, tournamentId: closed },
      { guildId: GUILD_B, tournamentId: otherGuild },
    ]);
    expect(repos.participants.isParticipant(GUILD_A, open, p.id)).toBe(false);
    expect(repos.participants.isParticipant(GUILD_A, closed, p.id)).toBe(false);
    expect(repos.participants.isParticipant(GUILD_B, otherGuild, p.id)).toBe(false);
    expect(repos.participants.isParticipant(GUILD_A, finished, p.id)).toBe(true);
    const details = JSON.parse(t.db.prepare('SELECT details FROM audit_log').get().details);
    expect(details.removedFromTournaments).toEqual([open, closed, otherGuild]);
  });

  it('devam eden turnuva engeli varsa hiçbir kayıt silinmez', () => {
    const { tournamentId: ongoing, players } = openTournament(2);
    const waiting = repos.tournaments.create(GUILD_A, {
      name: 'Bekleyen',
      maxParticipants: 8,
      createdBy: ORGANIZER,
    });
    repos.participants.add(GUILD_A, waiting, players[0].id, 1, T0);
    repos.tournaments.transitionStatus(GUILD_A, ongoing, 'kayit_acik', 'devam_ediyor');

    expect(repos.transactions.unlinkAccount({ playerId: players[0].id }).ok).toBe(false);
    expect(repos.participants.isParticipant(GUILD_A, waiting, players[0].id)).toBe(true);
  });

  it('bağlı değilse veya oyuncu yoksa reddeder', () => {
    const p = repos.players.getOrCreate('300000000000000001');
    expect(repos.transactions.unlinkAccount({ playerId: p.id }).reason).toBe('bagli_degil');
    expect(repos.transactions.unlinkAccount({ playerId: 9999 }).reason).toBe('bagli_degil');
    expect(auditActions()).toEqual([]);
  });

  it('devam eden turnuvadaki oyuncuyu engeller', () => {
    const { tournamentId, players } = openTournament(2);
    repos.tournaments.transitionStatus(GUILD_A, tournamentId, 'kayit_acik', 'devam_ediyor');

    expect(repos.transactions.unlinkAccount({ playerId: players[0].id })).toEqual({
      ok: false,
      reason: 'devam_eden_turnuva',
    });
    expect(repos.players.findById(players[0].id).osuUserId).not.toBeNull();
    expect(repos.participants.countOngoingTournamentsOfPlayer(players[0].id)).toBe(1);
  });

  it('kaydı açık veya tamamlanmış turnuva engel değildir', () => {
    const { players } = openTournament(2);
    expect(repos.transactions.unlinkAccount({ playerId: players[0].id }).ok).toBe(true);
  });
});

describe('transitionTournament', () => {
  const audit = () =>
    t.db.prepare('SELECT guild_id, action, target_id, details FROM audit_log').all();

  it('durumu değiştirir ve from/to ile denetim kaydı yazar', () => {
    const { tournamentId } = openTournament(2);
    const result = repos.transactions.transitionTournament(GUILD_A, {
      tournamentId,
      from: 'kayit_acik',
      to: 'kayit_kapali',
      actorId: ORGANIZER,
      action: 'turnuva_kayit_kapat',
      details: { participantCount: 2 },
    });
    expect(result).toEqual({ ok: true });
    expect(repos.tournaments.findById(GUILD_A, tournamentId).status).toBe('kayit_kapali');
    expect(audit()).toEqual([
      {
        guild_id: GUILD_A,
        action: 'turnuva_kayit_kapat',
        target_id: tournamentId,
        details: JSON.stringify({ from: 'kayit_acik', to: 'kayit_kapali', participantCount: 2 }),
      },
    ]);
  });

  it('durum beklenen değilse veya başka sunucudansa hiçbir şey yazmaz', () => {
    const { tournamentId } = openTournament(2);
    const input = {
      tournamentId,
      from: 'kayit_kapali',
      to: 'devam_ediyor',
      actorId: ORGANIZER,
      action: 'turnuva_baslat',
    };
    expect(repos.transactions.transitionTournament(GUILD_A, input)).toEqual({
      ok: false,
      reason: 'durum_degisti',
    });
    expect(
      repos.transactions.transitionTournament(GUILD_B, { ...input, from: 'kayit_acik' }).ok,
    ).toBe(false);
    expect(repos.tournaments.findById(GUILD_A, tournamentId).status).toBe('kayit_acik');
    expect(audit()).toEqual([]);
  });
});

describe('cancelTournament', () => {
  it('iptal eder, sebebi saklar ve önceki durumla denetim kaydı yazar', () => {
    const { tournamentId } = openTournament(2);
    const result = repos.transactions.cancelTournament(GUILD_A, {
      tournamentId,
      actorId: ORGANIZER,
      reason: 'Yetersiz katılım',
    });
    expect(result).toEqual({ ok: true, from: 'kayit_acik' });
    const tournament = repos.tournaments.findById(GUILD_A, tournamentId);
    expect(tournament).toMatchObject({ status: 'iptal', cancelReason: 'Yetersiz katılım' });
    expect(tournament.finishedAt).not.toBeNull();
    expect(repos.participants.count(GUILD_A, tournamentId)).toBe(2); // kayıtlar korunur
    const row = t.db.prepare('SELECT action, details FROM audit_log').get();
    expect(row.action).toBe('turnuva_iptal');
    expect(JSON.parse(row.details)).toEqual({
      from: 'kayit_acik',
      to: 'iptal',
      reason: 'Yetersiz katılım',
    });
  });

  it('bitmiş, iptal edilmiş veya başka sunucudaki turnuvada hiçbir şey yazmaz', () => {
    const { tournamentId } = openTournament(2);
    const input = { tournamentId, actorId: ORGANIZER, reason: 'x' };
    expect(repos.transactions.cancelTournament(GUILD_B, input).ok).toBe(false);
    repos.transactions.cancelTournament(GUILD_A, input);
    expect(repos.transactions.cancelTournament(GUILD_A, input)).toEqual({
      ok: false,
      reason: 'iptal_edilemez',
    });
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n).toBe(1);
  });
});
