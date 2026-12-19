/**
 * Faz 5 görev 12–13: turnuva durum geçişleri.
 * - Her durum değişikliği `audit_log`'a { from, to } ile yazılır (görev 12).
 * - Kural dışı geçişler her katmanda reddedilir ve iz bırakmaz (görev 13).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import { TRANSITIONS } from '../../src/lib/tournamentStatus.js';
import { createTournamentService } from '../../src/services/tournamentService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';

const ORGANIZER = '300000000000000001';
const STATUSES = Object.keys(TRANSITIONS);
const NOW = Date.parse('2026-12-19T12:00:00.000Z');

let t, service;
beforeEach(() => {
  t = createTestDb();
  service = createTournamentService({
    repos: t.repos,
    osuApi: { getUser: vi.fn() },
    now: () => NOW,
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
  });
  // Organizatör rolü yok: turnuvayı açan kişinin osu! hesabı bağlı olmalı.
  const creator = t.repos.players.getOrCreate(ORGANIZER);
  t.repos.players.linkOsuAccount(creator.id, {
    osuUserId: 777001,
    username: 'kurucu',
    countryCode: 'TR',
    rank: 1,
    pp: 1,
    avatarUrl: null,
  });
});
afterEach(() => t.close());

const FORM = {
  name: 'Kış Kupası',
  description: '',
  maxParticipants: '8',
  bestOf: '',
  rankRange: '',
};

function createWithPlayers(n, guildId = GUILD_A) {
  const tournament = service.create({ guildId, actorId: ORGANIZER, form: FORM });
  for (let i = 0; i < n; i++) {
    const p = t.repos.players.getOrCreate(`40000000000000${String(i).padStart(4, '0')}`);
    t.repos.participants.add(guildId, tournament.id, p.id, 1000 + i);
  }
  return tournament.id;
}

/** Bu turnuvanın durum değişikliği denetim kayıtları (oluşturma dahil), sırayla. */
const statusAudits = (tournamentId) =>
  t.db
    .prepare(
      `SELECT guild_id AS guildId, actor_discord_id AS actorId, action, details
         FROM audit_log WHERE target_type = 'tournament' AND target_id = ? ORDER BY id`,
    )
    .all(tournamentId)
    .map((row) => ({ ...row, details: JSON.parse(row.details ?? 'null') }));

const auditCount = () => t.db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n;
const status = (id) => t.repos.tournaments.findById(GUILD_A, id).status;

/** Final dahil tüm maçları player1 kazanacak şekilde oynatır. */
function playAll() {
  const pending = () =>
    t.db
      .prepare(
        `SELECT id, player1_id AS p1 FROM matches WHERE status = 'bekliyor'
            AND player1_id IS NOT NULL AND player2_id IS NOT NULL`,
      )
      .all();
  for (let open = pending(); open.length > 0; open = pending()) {
    for (const m of open) {
      t.repos.transactions.confirmMatchResult(GUILD_A, {
        matchId: m.id,
        winnerId: m.p1,
        player1Score: 1,
        player2Score: 0,
        status: 'onaylandi',
        actorId: ORGANIZER,
      });
    }
  }
}

describe('görev 12: her durum değişikliği audit_log’a yazılır', () => {
  it('olustur → kayit-kapat → baslat → tamamlandi: her adım { from, to } ile kayıtlı', () => {
    const id = createWithPlayers(3);
    service.closeRegistration({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id });
    service.start({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id });
    playAll();

    expect(status(id)).toBe('tamamlandi');
    const audits = statusAudits(id);
    expect(audits.map((a) => a.action)).toEqual([
      'turnuva_olustur',
      'turnuva_kayit_kapat',
      'turnuva_baslat',
      'turnuva_tamamla',
    ]);
    expect(audits.every((a) => a.guildId === GUILD_A && a.actorId === ORGANIZER)).toBe(true);
    expect(audits.slice(1).map((a) => [a.details.from, a.details.to])).toEqual([
      ['kayit_acik', 'kayit_kapali'],
      ['kayit_kapali', 'devam_ediyor'],
      ['devam_ediyor', 'tamamlandi'],
    ]);
  });

  it('kaydı açıkken doğrudan baslat: from kayit_acik', () => {
    const id = createWithPlayers(2);
    service.start({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id });
    const start = statusAudits(id).find((a) => a.action === 'turnuva_baslat');
    expect(start.details).toMatchObject({
      from: 'kayit_acik',
      to: 'devam_ediyor',
      participants: 2,
    });
  });

  it.each(['kayit_acik', 'kayit_kapali', 'devam_ediyor'])(
    '%s durumundan iptal: from/to ve sebep kayıtlı',
    (from) => {
      const id = createWithPlayers(2);
      if (from !== 'kayit_acik') {
        service.closeRegistration({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id });
      }
      if (from === 'devam_ediyor') {
        service.start({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id });
      }
      const { token } = service.prepareCancel({
        guildId: GUILD_A,
        actorId: ORGANIZER,
        tournamentId: id,
        reason: 'Yetersiz katılım',
      });
      service.confirmCancel({ guildId: GUILD_A, actorId: ORGANIZER, token });

      const cancel = statusAudits(id).at(-1);
      expect(cancel.action).toBe('turnuva_iptal');
      expect(cancel.details).toEqual({ from, to: 'iptal', reason: 'Yetersiz katılım' });
    },
  );

  it('durum değişikliğinin yolu yalnızca transactions.js: kaynakta başka yerden yazılmaz', () => {
    // Turnuva durumunu değiştiren üç yol: repository.transitionStatus, repository.cancel ve
    // final sonucundaki SQL. Hepsi transactions.js içinde, denetim kaydıyla aynı işlemde.
    const files = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith('.js')) files.push(path);
      }
    };
    walk('src');
    const offenders = files.filter((file) => {
      if (file.endsWith(join('db', 'transactions.js'))) return false;
      if (file.endsWith(join('repositories', 'tournamentRepository.js'))) return false;
      const code = readFileSync(file, 'utf8');
      return (
        /tournaments\.(transitionStatus|cancel)\(/.test(code) ||
        /UPDATE\s+tournaments[\s\S]{0,80}SET\s+status/i.test(code)
      );
    });
    expect(offenders).toEqual([]);
  });
});

describe('görev 13: kural dışı geçişler reddedilir', () => {
  describe('repository (en alt katman)', () => {
    const forbidden = STATUSES.flatMap((from) =>
      STATUSES.filter((to) => !TRANSITIONS[from].includes(to)).map((to) => [from, to]),
    );

    it('18 kural dışı geçişin hepsi hata fırlatır ve hiçbir şey yazmaz', () => {
      expect(forbidden).toHaveLength(18);
      for (const [from, to] of forbidden) {
        const id = t.repos.tournaments.create(GUILD_A, {
          name: `Kupa ${from}-${to}`,
          maxParticipants: 4,
          createdBy: ORGANIZER,
        });
        // Turnuvayı "from" durumuna kural içi yollarla getir.
        t.db.prepare('UPDATE tournaments SET status = ? WHERE id = ?').run(from, id);
        expect(
          () => t.repos.tournaments.transitionStatus(GUILD_A, id, from, to),
          `${from} → ${to}`,
        ).toThrow(/Kural dışı/);
        expect(status(id)).toBe(from);
      }
    });

    it('liste hâlinde "from" verilirse içindeki tek bir kural dışı geçiş bile reddedilir', () => {
      const id = t.repos.tournaments.create(GUILD_A, {
        name: 'Kupa',
        maxParticipants: 4,
        createdBy: ORGANIZER,
      });
      expect(() =>
        t.repos.tournaments.transitionStatus(GUILD_A, id, ['kayit_acik', 'iptal'], 'devam_ediyor'),
      ).toThrow(/iptal → devam_ediyor/);
      expect(status(id)).toBe('kayit_acik');
    });

    it('transitionTournament transaction’ı kural dışı geçişte denetim kaydı bırakmaz', () => {
      const id = createWithPlayers(0);
      const before = auditCount();
      expect(() =>
        t.repos.transactions.transitionTournament(GUILD_A, {
          tournamentId: id,
          from: 'kayit_acik',
          to: 'tamamlandi',
          actorId: ORGANIZER,
          action: 'hile',
        }),
      ).toThrow(/Kural dışı/);
      expect(auditCount()).toBe(before);
      expect(status(id)).toBe('kayit_acik');
    });
  });

  describe('servis (kullanıcıya anlaşılır hata, iz yok)', () => {
    /** @returns {Promise<UserError>} */
    const userError = async (fn) => {
      const error = await Promise.resolve()
        .then(fn)
        .catch((e) => e);
      expect(error).toBeInstanceOf(UserError);
      expect(error.next).toBeTruthy();
      return error;
    };

    /** Turnuvayı istenen duruma kural içi yollarla getirir. */
    function inStatus(target) {
      const id = createWithPlayers(2);
      if (target === 'kayit_acik') return id;
      if (target === 'iptal') {
        const { token } = service.prepareCancel({
          guildId: GUILD_A,
          actorId: ORGANIZER,
          tournamentId: id,
          reason: 'test',
        });
        service.confirmCancel({ guildId: GUILD_A, actorId: ORGANIZER, token });
        return id;
      }
      service.closeRegistration({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id });
      if (target === 'kayit_kapali') return id;
      service.start({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id });
      if (target === 'devam_ediyor') return id;
      playAll();
      return id;
    }

    it.each(['kayit_kapali', 'devam_ediyor', 'tamamlandi', 'iptal'])(
      '%s: kayıt kapatılamaz',
      async (from) => {
        const id = inStatus(from);
        const before = auditCount();
        await userError(() =>
          service.closeRegistration({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id }),
        );
        expect(status(id)).toBe(from);
        expect(auditCount()).toBe(before);
      },
    );

    it.each(['devam_ediyor', 'tamamlandi', 'iptal'])('%s: başlatılamaz', async (from) => {
      const id = inStatus(from);
      const before = auditCount();
      const matches = t.db.prepare('SELECT COUNT(*) AS n FROM matches').get().n;
      await userError(() => service.prepareStart({ guildId: GUILD_A, tournamentId: id }));
      await userError(() =>
        service.start({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id }),
      );
      expect(status(id)).toBe(from);
      expect(auditCount()).toBe(before);
      expect(t.db.prepare('SELECT COUNT(*) AS n FROM matches').get().n).toBe(matches);
    });

    it.each(['tamamlandi', 'iptal'])('%s: iptal edilemez', async (from) => {
      const id = inStatus(from);
      const before = auditCount();
      await userError(() =>
        service.prepareCancel({
          guildId: GUILD_A,
          actorId: ORGANIZER,
          tournamentId: id,
          reason: 'tekrar',
        }),
      );
      expect(status(id)).toBe(from);
      expect(auditCount()).toBe(before);
    });

    it('2 katılımcıdan azla başlatılamaz', async () => {
      const id = createWithPlayers(1);
      const error = await userError(() =>
        service.start({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id }),
      );
      expect(error.what).toContain('en az 2 katılımcı');
      expect(status(id)).toBe('kayit_acik');
    });

    it('turnuvayı açmayan oyuncu hiçbir geçiş yapamaz; sunucu yöneticisi yapabilir', async () => {
      const id = createWithPlayers(2);
      const OTHER = '300000000000000002';
      const before = auditCount();
      await userError(() =>
        service.closeRegistration({ guildId: GUILD_A, actorId: OTHER, tournamentId: id }),
      );
      await userError(() =>
        service.prepareStart({ guildId: GUILD_A, actorId: OTHER, tournamentId: id }),
      );
      await userError(() => service.start({ guildId: GUILD_A, actorId: OTHER, tournamentId: id }));
      await userError(() =>
        service.prepareCancel({ guildId: GUILD_A, actorId: OTHER, tournamentId: id, reason: 'x' }),
      );
      expect(status(id)).toBe('kayit_acik');
      expect(auditCount()).toBe(before);

      service.closeRegistration({
        guildId: GUILD_A,
        actorId: OTHER,
        isAdmin: true,
        tournamentId: id,
      });
      expect(status(id)).toBe('kayit_kapali');
    });

    it('başka sunucunun turnuvasında hiçbir geçiş yapılamaz', async () => {
      const id = createWithPlayers(2, GUILD_B);
      const before = auditCount();
      await userError(() =>
        service.closeRegistration({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id }),
      );
      await userError(() =>
        service.start({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id }),
      );
      await userError(() =>
        service.prepareCancel({
          guildId: GUILD_A,
          actorId: ORGANIZER,
          tournamentId: id,
          reason: 'x',
        }),
      );
      expect(t.repos.tournaments.findById(GUILD_B, id).status).toBe('kayit_acik');
      expect(auditCount()).toBe(before);
    });

    it('çift başlatma: ikinci istek ağacı yeniden üretmez, tek denetim kaydı', async () => {
      const id = createWithPlayers(4);
      service.start({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id });
      await userError(() =>
        service.start({ guildId: GUILD_A, actorId: ORGANIZER, tournamentId: id }),
      );
      expect(t.db.prepare('SELECT COUNT(*) AS n FROM matches').get().n).toBe(3);
      expect(statusAudits(id).filter((a) => a.action === 'turnuva_baslat')).toHaveLength(1);
    });
  });
});
