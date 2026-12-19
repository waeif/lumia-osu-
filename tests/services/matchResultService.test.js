/**
 * Faz 6: maç sonuç sistemi — bildir → onayla → ilerle; itiraz → düzelt; yetki ve skor kuralları.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import {
  assertScoreFitsBestOf,
  createMatchResultService,
  currentRound,
  parseScore,
  resultFromScore,
  validateReason,
} from '../../src/services/matchResultService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { CREATOR, discordOf, startedTournament } from '../helpers/results.js';

const ADMIN = '300000000000000002';
const STRANGER = '300000000000000099';
const NOW = Date.parse('2026-12-19T12:00:00.000Z');

let t, s, results, clock, tokens;
beforeEach(() => {
  t = createTestDb();
  clock = NOW;
  tokens = 0;
  results = createMatchResultService({
    repos: t.repos,
    now: () => clock,
    randomToken: () => `tok${++tokens}`,
  });
  s = startedTournament(t, GUILD_A);
});
afterEach(() => t.close());

const match = (id) => t.repos.matches.findById(GUILD_A, id);
const tournament = () => t.repos.tournaments.findById(GUILD_A, s.tournamentId);
const auditActions = () =>
  t.db
    .prepare('SELECT action FROM audit_log ORDER BY id')
    .all()
    .map((r) => r.action);

/** @param {() => unknown} fn */
function userError(fn) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UserError);
    return error;
  }
  throw new Error('UserError bekleniyordu');
}

const report = (actorId, matchId, score, extra = {}) =>
  results.report({ guildId: GUILD_A, actorId, matchId, score, ...extra });
const respond = (actorId, reportId, action, extra = {}) =>
  results.respond({ guildId: GUILD_A, actorId, reportId, action, ...extra });

describe('skor kuralları (saf fonksiyonlar)', () => {
  it('skor biçimi: "3-1", "3 - 1", "3:1"', () => {
    expect(parseScore('3-1')).toEqual([3, 1]);
    expect(parseScore(' 3 - 1 ')).toEqual([3, 1]);
    expect(parseScore('3:1')).toEqual([3, 1]);
    expect(userError(() => parseScore('3')).what).toContain('**skor**');
    expect(() => parseScore('üç-bir')).toThrow(UserError);
  });

  it('BO kuralı: BO5 → 3-0, 3-1, 3-2 (ve tersleri)', () => {
    for (const [a, b] of [
      [3, 0],
      [3, 1],
      [3, 2],
      [2, 3],
      [0, 3],
    ]) {
      expect(() => assertScoreFitsBestOf(5, a, b)).not.toThrow();
    }
    for (const [a, b] of [
      [4, 1],
      [2, 1],
      [3, 3],
      [0, 0],
    ]) {
      expect(() => assertScoreFitsBestOf(5, a, b)).toThrow(UserError);
    }
    expect(userError(() => assertScoreFitsBestOf(7, 3, 1)).what).toBe(
      'Bu maç BO7: kazanan skoru 4, kaybeden skoru 0–3 olmalı.',
    );
    expect(userError(() => assertScoreFitsBestOf(1, 2, 0)).what).toContain('kaybeden skoru 0');
  });

  it('kazanan skordan anlaşılır (maçtaki sırayla)', () => {
    const m = { bestOf: 3, player1Id: 10, player2Id: 20 };
    expect(resultFromScore(m, '1-2')).toEqual({
      winnerId: 20,
      loserId: 10,
      player1Score: 1,
      player2Score: 2,
      winnerScore: 2,
      loserScore: 1,
    });
  });

  it('sebep zorunlu ve sınırlı', () => {
    expect(validateReason('  skor   yanlış ')).toBe('skor yanlış');
    expect(() => validateReason(' ')).toThrow(UserError);
    expect(() => validateReason('x'.repeat(201))).toThrow(UserError);
    expect(() => validateReason('a\u200bb')).toThrow(UserError);
  });

  it('şu anki tur: kesinleşmemiş maçı olan ilk tur', () => {
    expect(
      currentRound([
        { round: 1, status: 'onaylandi' },
        { round: 1, status: 'bay' },
        { round: 2, status: 'bekliyor' },
      ]),
    ).toBe(2);
    expect(currentRound([{ round: 2, status: 'onaylandi' }])).toBe(2);
  });
});

describe('bildir → onayla → ilerle', () => {
  it('oyuncu bildirir; maç "bildirildi", rakip onaylayınca kazanan sonraki maça geçer', () => {
    const m1 = s.matchAt(1, 1);
    const reported = report(discordOf(1), m1, '2-1');
    expect(reported).toMatchObject({ kind: 'bildirildi', opponentDiscordId: discordOf(4) });
    expect(match(m1).status).toBe('bildirildi');
    expect(match(s.matchAt(2, 1)).player1Id).toBeNull(); // henüz ilerlemedi

    const outcome = respond(discordOf(4), reported.reportId, 'onayla');
    expect(outcome.kind).toBe('kesinlesti');
    expect(outcome.match).toMatchObject({
      status: 'onaylandi',
      winnerId: s.playerIds[0],
      player1Score: 2,
      player2Score: 1,
      confirmedBy: discordOf(4),
    });
    expect(outcome.nextMatch.player1Id).toBe(s.playerIds[0]);
    expect(outcome.tournamentFinished).toBe(false);
    expect(t.repos.matchReports.findById(GUILD_A, reported.reportId).status).toBe('kabul');
    expect(auditActions().slice(-2)).toEqual(['sonuc_bildir', 'sonuc_onayla']);
  });

  it('kaybeden de bildirebilir (skor maçtaki sırayla)', () => {
    const m1 = s.matchAt(1, 1);
    // o4 kaybettiğini bildiriyor: skor maçtaki sırayla (o1-o4) → 2-0, kazanan o1.
    const r = report(discordOf(4), m1, '2-0');
    respond(discordOf(1), r.reportId, 'onayla');
    expect(match(m1).winnerId).toBe(s.playerIds[0]);
  });

  it('rakip aynı sonucu bildirirse onay sayılır', () => {
    const m1 = s.matchAt(1, 1);
    report(discordOf(1), m1, '2-0');
    const outcome = report(discordOf(4), m1, '2-0');
    expect(outcome.kind).toBe('kesinlesti');
    expect(match(m1).status).toBe('onaylandi');
  });

  it('final onaylanınca turnuva tamamlanır, şampiyon döner', () => {
    respond(discordOf(4), report(discordOf(1), s.matchAt(1, 1), '2-0').reportId, 'onayla');
    respond(discordOf(3), report(discordOf(2), s.matchAt(1, 2), '2-1').reportId, 'onayla');
    const final = s.matchAt(2, 1);
    expect(match(final)).toMatchObject({
      player1Id: s.playerIds[0],
      player2Id: s.playerIds[1],
    });
    const outcome = respond(discordOf(1), report(discordOf(2), final, '1-2').reportId, 'onayla');
    expect(outcome).toMatchObject({ tournamentFinished: true, nextMatch: null });
    expect(outcome.champion.id).toBe(s.playerIds[1]);
    expect(tournament()).toMatchObject({
      status: 'tamamlandi',
      championPlayerId: s.playerIds[1],
    });
    expect(auditActions().at(-1)).toBe('turnuva_tamamla');
  });

  it('maçta oynamayan turnuva yöneticisinin bildirimi doğrudan kesinleşir', () => {
    const m1 = s.matchAt(1, 1);
    const outcome = report(CREATOR, m1, '0-2');
    expect(outcome.kind).toBe('kesinlesti');
    expect(match(m1)).toMatchObject({ status: 'onaylandi', winnerId: s.playerIds[3] });

    const m2 = s.matchAt(1, 2);
    expect(report(ADMIN, m2, '2-0', { isAdmin: true }).kind).toBe('kesinlesti');
  });
});

describe('yetki ve geçersiz bildirimler', () => {
  it('başkasının maçına bildirim reddedilir', () => {
    const m1 = s.matchAt(1, 1);
    expect(userError(() => report(discordOf(2), m1, '2-0')).what).toContain('yalnızca maçın');
    expect(userError(() => report(STRANGER, m1, '2-0')).what).toContain('yalnızca maçın');
    expect(match(m1).status).toBe('bekliyor');
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM match_reports').get().n).toBe(0);
  });

  it('başka sunucudan maç bulunamaz', () => {
    expect(
      userError(() =>
        results.report({
          guildId: GUILD_B,
          actorId: discordOf(1),
          matchId: s.matchAt(1, 1),
          score: '2-0',
        }),
      ).what,
    ).toBe('Bu maç bulunamadı.');
  });

  it('BO3 dışı skor reddedilir', () => {
    expect(userError(() => report(discordOf(1), s.matchAt(1, 1), '3-0')).what).toContain('BO3');
  });

  it('oyuncuları belli olmayan maç bildirilemez', () => {
    expect(userError(() => report(CREATOR, s.matchAt(2, 1), '2-0')).what).toContain('belli değil');
  });

  it('aynı oyuncu iki kez bildiremez; kendi bildirimini onaylayamaz', () => {
    const m1 = s.matchAt(1, 1);
    const r = report(discordOf(1), m1, '2-0');
    expect(userError(() => report(discordOf(1), m1, '2-1')).what).toContain('zaten bildirdin');
    expect(userError(() => respond(discordOf(1), r.reportId, 'onayla')).what).toContain(
      'Kendi bildirdiğin',
    );
    expect(userError(() => respond(discordOf(1), r.reportId, 'itiraz')).what).toContain(
      'Kendi bildirimine',
    );
    expect(userError(() => respond(STRANGER, r.reportId, 'onayla')).what).toContain('yalnızca');
    expect(match(m1).status).toBe('bildirildi');
  });

  it('kesinleşmiş maç yeniden bildirilemez; eski buton işlem yapmaz', () => {
    const m1 = s.matchAt(1, 1);
    const r = report(discordOf(1), m1, '2-0');
    respond(discordOf(4), r.reportId, 'onayla');
    expect(userError(() => report(discordOf(4), m1, '0-2')).what).toContain('zaten kesinleşti');
    expect(userError(() => respond(discordOf(4), r.reportId, 'onayla')).what).toContain(
      'artık geçerli değil',
    );
  });

  it('iptal edilen turnuvada bildirim yapılamaz', () => {
    t.repos.tournaments.cancel(GUILD_A, s.tournamentId, 'test');
    expect(userError(() => report(discordOf(1), s.matchAt(1, 1), '2-0')).what).toContain(
      'devam etmiyor',
    );
  });
});

describe('itiraz → düzelt', () => {
  it('rakip itiraz eder: maç ve bildirim "itiraz"; oyuncular artık bildiremez/onaylayamaz', () => {
    const m1 = s.matchAt(1, 1);
    const r = report(discordOf(1), m1, '2-0');
    const outcome = respond(discordOf(4), r.reportId, 'itiraz');
    expect(outcome.kind).toBe('itiraz');
    expect(match(m1).status).toBe('itiraz');
    expect(t.repos.matchReports.findById(GUILD_A, r.reportId)).toMatchObject({
      status: 'itiraz',
      respondedBy: discordOf(4),
    });
    expect(auditActions().at(-1)).toBe('sonuc_itiraz');
    expect(userError(() => report(discordOf(4), m1, '0-2')).what).toContain('tartışmalı');
    expect(userError(() => respond(discordOf(4), r.reportId, 'onayla')).what).toContain(
      'tartışmalı',
    );
  });

  it('ters bildirim otomatik itiraz olur; iki bildirim de kayıtlı kalır', () => {
    const m1 = s.matchAt(1, 1);
    report(discordOf(1), m1, '2-0');
    expect(report(discordOf(4), m1, '1-2').kind).toBe('itiraz');
    expect(match(m1).status).toBe('itiraz');
    expect(t.repos.matchReports.listByMatch(GUILD_A, m1).map((r) => r.status)).toEqual([
      'itiraz',
      'itiraz',
    ]);
  });

  it('yönetici itirazı onay butonuyla (bildirimi kabul ederek) çözebilir', () => {
    const m1 = s.matchAt(1, 1);
    const r = report(discordOf(1), m1, '2-0');
    respond(discordOf(4), r.reportId, 'itiraz');
    const outcome = respond(CREATOR, r.reportId, 'onayla');
    expect(outcome.match).toMatchObject({ status: 'onaylandi', winnerId: s.playerIds[0] });
  });

  it('yönetici itirazı /sonuc duzelt ile çözer: onay → düzeltildi, kazanan ilerler', () => {
    const m1 = s.matchAt(1, 1);
    respond(discordOf(4), report(discordOf(1), m1, '2-0').reportId, 'itiraz');

    const pending = results.prepareCorrection({
      guildId: GUILD_A,
      actorId: CREATOR,
      matchId: m1,
      score: '1-2',
      reason: 'Ekran görüntüsü kontrol edildi',
    });
    expect(match(m1).status).toBe('itiraz'); // onaydan önce değişiklik yok
    const outcome = results.confirmCorrection({
      guildId: GUILD_A,
      actorId: CREATOR,
      token: pending.token,
    });
    expect(outcome.match).toMatchObject({
      status: 'duzeltildi',
      winnerId: s.playerIds[3],
      player1Score: 1,
      player2Score: 2,
    });
    expect(outcome.previous.winnerId).toBeNull();
    expect(outcome.nextMatch.player1Id).toBe(s.playerIds[3]);
    expect(
      t.repos.matchReports.listByMatch(GUILD_A, m1).every((r) => r.status === 'gecersiz'),
    ).toBe(true);
    const audit = t.db.prepare("SELECT details FROM audit_log WHERE action = 'sonuc_duzelt'").get();
    expect(JSON.parse(audit.details).reason).toBe('Ekran görüntüsü kontrol edildi');
  });

  it('kesinleşmiş sonucu düzeltir; yeni kazanan sonraki maçta eskisinin yerini alır', () => {
    const m1 = s.matchAt(1, 1);
    report(CREATOR, m1, '2-0');
    const pending = results.prepareCorrection({
      guildId: GUILD_A,
      actorId: CREATOR,
      matchId: m1,
      score: '0-2',
      reason: 'Skor ters girilmiş',
    });
    const outcome = results.confirmCorrection({
      guildId: GUILD_A,
      actorId: CREATOR,
      token: pending.token,
    });
    expect(outcome.previous).toEqual({
      winnerId: s.playerIds[0],
      player1Score: 2,
      player2Score: 0,
    });
    expect(match(s.matchAt(2, 1)).player1Id).toBe(s.playerIds[3]);
  });

  it('sonraki maç bildirildiyse düzeltme engellenir', () => {
    report(CREATOR, s.matchAt(1, 1), '2-0');
    report(CREATOR, s.matchAt(1, 2), '2-0');
    report(discordOf(1), s.matchAt(2, 1), '2-0'); // final bildirildi
    expect(
      userError(() =>
        results.prepareCorrection({
          guildId: GUILD_A,
          actorId: CREATOR,
          matchId: s.matchAt(1, 1),
          score: '0-2',
          reason: 'x',
        }),
      ).next,
    ).toContain('Önce sonraki tur maçını');
  });

  it('final düzeltilirse şampiyon değişir', () => {
    report(CREATOR, s.matchAt(1, 1), '2-0');
    report(CREATOR, s.matchAt(1, 2), '2-0');
    report(CREATOR, s.matchAt(2, 1), '2-0');
    const pending = results.prepareCorrection({
      guildId: GUILD_A,
      actorId: CREATOR,
      matchId: s.matchAt(2, 1),
      score: '1-2',
      reason: 'Final skoru yanlış',
    });
    const outcome = results.confirmCorrection({
      guildId: GUILD_A,
      actorId: CREATOR,
      token: pending.token,
    });
    expect(outcome.champion.id).toBe(s.playerIds[1]);
    expect(tournament().championPlayerId).toBe(s.playerIds[1]);
  });

  it('düzeltme: yalnızca yönetici, sebep zorunlu, bekleyen/bay maç ve aynı sonuç reddedilir', () => {
    const m1 = s.matchAt(1, 1);
    const base = { guildId: GUILD_A, matchId: m1, score: '2-0', reason: 'sebep' };
    expect(
      userError(() => results.prepareCorrection({ ...base, actorId: discordOf(2) })).what,
    ).toContain('yalnızca onu açan kişi');
    expect(() => results.prepareCorrection({ ...base, actorId: CREATOR, reason: '' })).toThrow(
      /sebep/,
    );
    expect(
      userError(() => results.prepareCorrection({ ...base, actorId: CREATOR })).what,
    ).toContain('bildirilmiş bir sonucu yok');
    report(CREATOR, m1, '2-0');
    expect(
      userError(() => results.prepareCorrection({ ...base, actorId: CREATOR })).what,
    ).toContain('aynı');
  });

  it('kendi maçında yönetici yetkisi kullanılamaz', () => {
    // Turnuvayı açan kişi aynı zamanda oyuncu olsun: 2. turnuvayı o1 açıyor gibi davran.
    t.db
      .prepare('UPDATE tournaments SET created_by = ? WHERE id = ?')
      .run(discordOf(1), s.tournamentId);
    const m1 = s.matchAt(1, 1);
    // Bildirimi doğrudan kesinleşmez, rakip onayı beklenir.
    expect(report(discordOf(1), m1, '2-0').kind).toBe('bildirildi');
    respond(discordOf(4), t.repos.matchReports.findPendingByMatch(GUILD_A, m1).id, 'itiraz');
    expect(
      userError(() =>
        results.prepareCorrection({
          guildId: GUILD_A,
          actorId: discordOf(1),
          matchId: m1,
          score: '2-0',
          reason: 'benim maçım',
        }),
      ).what,
    ).toContain('Kendi oynadığın');
  });

  it('düzeltme onayı: tek kullanımlık, sahibine ait, 5 dk sonra geçersiz, vazgeçilebilir', () => {
    const m1 = s.matchAt(1, 1);
    report(CREATOR, m1, '2-0');
    const input = { guildId: GUILD_A, actorId: CREATOR, matchId: m1, score: '0-2', reason: 'x' };

    const p1 = results.prepareCorrection(input);
    expect(
      userError(() =>
        results.confirmCorrection({
          guildId: GUILD_A,
          actorId: ADMIN,
          isAdmin: true,
          token: p1.token,
        }),
      ).what,
    ).toContain('sana ait değil');
    clock += 5 * 60_000;
    expect(
      userError(() =>
        results.confirmCorrection({ guildId: GUILD_A, actorId: CREATOR, token: p1.token }),
      ).what,
    ).toContain('artık geçerli değil');

    const p2 = results.prepareCorrection(input);
    expect(results.discardCorrection({ actorId: CREATOR, token: p2.token })).toBe(true);
    expect(() =>
      results.confirmCorrection({ guildId: GUILD_A, actorId: CREATOR, token: p2.token }),
    ).toThrow(UserError);

    const p3 = results.prepareCorrection(input);
    results.confirmCorrection({ guildId: GUILD_A, actorId: CREATOR, token: p3.token });
    expect(() =>
      results.confirmCorrection({ guildId: GUILD_A, actorId: CREATOR, token: p3.token }),
    ).toThrow(/artık geçerli değil/);
    expect(match(m1).winnerId).toBe(s.playerIds[3]);
  });

  it('onay beklerken maç değiştiyse düzeltme yapılmaz', () => {
    const m1 = s.matchAt(1, 1);
    report(CREATOR, m1, '2-0');
    const p = results.prepareCorrection({
      guildId: GUILD_A,
      actorId: CREATOR,
      matchId: m1,
      score: '0-2',
      reason: 'x',
    });
    const other = results.prepareCorrection({
      guildId: GUILD_A,
      actorId: ADMIN,
      isAdmin: true,
      matchId: m1,
      score: '2-1',
      reason: 'y',
    });
    results.confirmCorrection({
      guildId: GUILD_A,
      actorId: ADMIN,
      isAdmin: true,
      token: other.token,
    });
    expect(
      userError(() =>
        results.confirmCorrection({ guildId: GUILD_A, actorId: CREATOR, token: p.token }),
      ).what,
    ).toContain('değişti');
    expect(match(m1)).toMatchObject({ player1Score: 2, player2Score: 1 });
  });
});

describe('/eslesmeler verisi ve öneriler', () => {
  it('tek devam eden turnuva otomatik seçilir; oyuncunun kimliği döner', () => {
    const view = results.getBracket({
      guildId: GUILD_A,
      tournamentId: null,
      viewerId: discordOf(2),
    });
    expect(view).toMatchObject({ rounds: 2, current: 1, viewerPlayerId: s.playerIds[1] });
    expect(view.matches).toHaveLength(3);
    expect(
      userError(() =>
        results.getBracket({ guildId: GUILD_B, tournamentId: null, viewerId: STRANGER }),
      ).what,
    ).toContain('devam eden bir turnuva yok');
    expect(
      userError(() =>
        results.getBracket({ guildId: GUILD_B, tournamentId: s.tournamentId, viewerId: STRANGER }),
      ).what,
    ).toBe('Bu turnuva bulunamadı.');
  });

  it('öneriler: oyuncuya yalnızca kendi maçı, yöneticiye tüm açık maçlar', () => {
    const own = results.suggestMatches({ guildId: GUILD_A, actorId: discordOf(1), mode: 'bildir' });
    expect(own).toEqual([
      { name: 'Kış Kupası · Yarı Final · Maç 1 · o1 vs o4 (Bekliyor)', value: s.matchAt(1, 1) },
    ]);
    expect(
      results.suggestMatches({ guildId: GUILD_A, actorId: CREATOR, mode: 'bildir' }),
    ).toHaveLength(2);
    expect(results.suggestMatches({ guildId: GUILD_A, actorId: STRANGER, mode: 'bildir' })).toEqual(
      [],
    );
    expect(
      results.suggestMatches({
        guildId: GUILD_A,
        actorId: ADMIN,
        isAdmin: true,
        mode: 'bildir',
        query: 'O2',
      }),
    ).toHaveLength(1);
    expect(results.suggestMatches({ guildId: GUILD_A, actorId: CREATOR, mode: 'duzelt' })).toEqual(
      [],
    );
    report(CREATOR, s.matchAt(1, 1), '2-0');
    expect(
      results.suggestMatches({ guildId: GUILD_A, actorId: CREATOR, mode: 'duzelt' }),
    ).toHaveLength(1);
    expect(
      results.suggestMatches({ guildId: GUILD_A, actorId: discordOf(1), mode: 'duzelt' }),
    ).toEqual([]);
  });
});
