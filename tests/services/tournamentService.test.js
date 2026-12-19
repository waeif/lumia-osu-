import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import {
  canTransition,
  createTournamentService,
  TRANSITIONS,
  validateTournamentForm,
} from '../../src/services/tournamentService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';

const ORGANIZER = '300000000000000001';
const VALID = Object.freeze({
  name: 'Kış Kupası 2026',
  description: '',
  maxParticipants: '16',
  bestOf: '',
  rankRange: '',
});
const form = (overrides = {}) => ({ ...VALID, ...overrides });

let t;
/** Discord kullanıcısına osu! hesabı bağlar (turnuva açmak için gerekli). */
function linkOsu(discordId, osuUserId) {
  const p = t.repos.players.getOrCreate(discordId);
  t.repos.players.linkOsuAccount(p.id, {
    osuUserId,
    username: `osu${osuUserId}`,
    countryCode: 'TR',
    rank: 1,
    pp: 1,
    avatarUrl: null,
  });
}

/** Hatanın UserError olduğunu ve mesajın alan adını içerdiğini doğrular. */
function expectFieldError(overrides, field) {
  let error;
  try {
    validateTournamentForm(form(overrides));
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(UserError);
  expect(error.what).toContain(`**${field}**`);
  expect(error.next).toBeTruthy();
}

describe('validateTournamentForm', () => {
  it('geçerli formu temizler; boş alanlar varsayılan olur', () => {
    expect(validateTournamentForm(form({ name: '  Kış   Kupası  ' }))).toEqual({
      name: 'Kış Kupası',
      description: null,
      maxParticipants: 16,
      bestOf: 1,
      rankMin: null,
      rankMax: null,
    });
  });

  describe('Ad', () => {
    it('boş veya yalnızca boşluk olamaz', () => {
      expectFieldError({ name: '' }, 'Ad');
      expectFieldError({ name: '   ' }, 'Ad');
    });

    it('64 karakter kabul, 65 ret', () => {
      expect(validateTournamentForm(form({ name: 'a'.repeat(64) })).name).toHaveLength(64);
      expectFieldError({ name: 'a'.repeat(65) }, 'Ad');
    });

    it('görünmeyen karakterleri ve satır sonunu reddeder', () => {
      expectFieldError({ name: 'Kupa\u200b' }, 'Ad'); // sıfır genişlikli boşluk
      expectFieldError({ name: 'Kupa\u202eesrev' }, 'Ad'); // yön değiştirme
      expectFieldError({ name: 'Kupa\nİkinci satır' }, 'Ad');
    });

    it('@everyone metni ad olarak saklanabilir (bahsetmeler mesajda kapalıdır)', () => {
      expect(validateTournamentForm(form({ name: '@everyone kupası' })).name).toBe(
        '@everyone kupası',
      );
    });
  });

  describe('Açıklama', () => {
    it('satır sonlarını korur, 500 karakter sınırı', () => {
      expect(validateTournamentForm(form({ description: 'a\nb' })).description).toBe('a\nb');
      expect(
        validateTournamentForm(form({ description: 'x'.repeat(500) })).description,
      ).toHaveLength(500);
      expectFieldError({ description: 'x'.repeat(501) }, 'Açıklama');
    });

    it('görünmeyen karakterleri reddeder', () => {
      expectFieldError({ description: 'a\u200bb' }, 'Açıklama');
      expectFieldError({ description: 'a\u0007b' }, 'Açıklama');
    });
  });

  describe('Kontenjan', () => {
    it.each(['2', '64', ' 8 '])('"%s" kabul', (value) => {
      expect(validateTournamentForm(form({ maxParticipants: value })).maxParticipants).toBe(
        Number(value),
      );
    });

    it.each(['', '1', '65', '0', '-4', '8.5', 'on altı', '1e1'])('"%s" ret', (value) => {
      expectFieldError({ maxParticipants: value }, 'Kontenjan');
    });
  });

  describe('Maç formatı', () => {
    it.each([
      ['', 1],
      ['5', 5],
      ['bo3', 3],
      ['BO 13', 13],
    ])('"%s" → BO%i', (value, expected) => {
      expect(validateTournamentForm(form({ bestOf: value })).bestOf).toBe(expected);
    });

    it.each(['2', 'BO4', 'BO15', 'üç', 'BO-1'])('"%s" ret', (value) => {
      expectFieldError({ bestOf: value }, 'Maç formatı');
    });
  });

  describe('Rank aralığı', () => {
    it.each([
      ['1000-50000', 1000, 50000],
      ['1.000 - 50.000', 1000, 50000],
      ['1,000–50,000', 1000, 50000],
      ['500-500', 500, 500],
    ])('"%s" kabul', (value, rankMin, rankMax) => {
      expect(validateTournamentForm(form({ rankRange: value }))).toMatchObject({
        rankMin,
        rankMax,
      });
    });

    it.each(['1000', '50000-1000', '0-100', 'a-b', '1-2-3', '1-99999999'])('"%s" ret', (value) => {
      expectFieldError({ rankRange: value }, 'Rank aralığı');
    });
  });
});

describe('canTransition (durum geçişleri)', () => {
  const ALL = ['kayit_acik', 'kayit_kapali', 'devam_ediyor', 'tamamlandi', 'iptal'];
  const ALLOWED = new Set([
    'kayit_acik>kayit_kapali',
    'kayit_acik>devam_ediyor',
    'kayit_acik>iptal',
    'kayit_kapali>devam_ediyor',
    'kayit_kapali>iptal',
    'devam_ediyor>tamamlandi',
    'devam_ediyor>iptal',
  ]);

  it('25 olası geçişin yalnızca 7 tanesine izin verir', () => {
    for (const from of ALL) {
      for (const to of ALL) {
        expect(canTransition(from, to), `${from} → ${to}`).toBe(ALLOWED.has(`${from}>${to}`));
      }
    }
  });

  it('bitmiş turnuva hiçbir duruma geçemez', () => {
    expect(TRANSITIONS.tamamlandi).toEqual([]);
    expect(TRANSITIONS.iptal).toEqual([]);
  });

  it('bilinmeyen durum reddedilir', () => {
    expect(canTransition('yok', 'iptal')).toBe(false);
    expect(canTransition('__proto__', 'iptal')).toBe(false);
    expect(canTransition('kayit_acik', 'yok')).toBe(false);
  });
});

describe('createTournamentService.create', () => {
  let service;
  beforeEach(() => {
    t = createTestDb();
    service = createTournamentService({ repos: t.repos });
    linkOsu(ORGANIZER, 777001);
  });
  afterEach(() => t.close());

  const auditRows = () =>
    t.db
      .prepare('SELECT guild_id, actor_discord_id, action, target_id, details FROM audit_log')
      .all();

  it('turnuvayı kayit_acik durumunda oluşturur ve denetim kaydı yazar', () => {
    const tournament = service.create({
      guildId: GUILD_A,
      actorId: ORGANIZER,
      form: form({ bestOf: 'BO5', rankRange: '1000-50000', description: 'Açıklama' }),
    });

    expect(tournament).toMatchObject({
      guildId: GUILD_A,
      name: 'Kış Kupası 2026',
      description: 'Açıklama',
      status: 'kayit_acik',
      maxParticipants: 16,
      bestOf: 5,
      rankMin: 1000,
      rankMax: 50000,
      createdBy: ORGANIZER,
    });
    expect(auditRows()).toEqual([
      {
        guild_id: GUILD_A,
        actor_discord_id: ORGANIZER,
        action: 'turnuva_olustur',
        target_id: tournament.id,
        details: JSON.stringify({
          name: 'Kış Kupası 2026',
          maxParticipants: 16,
          bestOf: 5,
          rankMin: 1000,
          rankMax: 50000,
        }),
      },
    ]);
  });

  it('aynı sunucuda aynı adla aktif turnuva varsa reddeder, denetim kaydı eklenmez', () => {
    const SECOND = '300000000000000002';
    linkOsu(SECOND, 777002);
    service.create({ guildId: GUILD_A, actorId: ORGANIZER, form: form() });
    expect(() => service.create({ guildId: GUILD_A, actorId: SECOND, form: form() })).toThrow(
      /aynı adla/,
    );
    expect(auditRows()).toHaveLength(1);
  });

  it('osu! hesabı bağlı olmayan turnuva açamaz (organizatör rolü yok)', () => {
    expect(() =>
      service.create({ guildId: GUILD_A, actorId: '300000000000000099', form: form() }),
    ).toThrow(/osu! hesabının bağlı/);
    expect(auditRows()).toEqual([]);
  });

  it('kişi başı en fazla 1 bitmemiş turnuva; bitince yenisi açılabilir', () => {
    const first = service.create({ guildId: GUILD_A, actorId: ORGANIZER, form: form() });
    expect(() =>
      service.create({ guildId: GUILD_A, actorId: ORGANIZER, form: form({ name: 'İkinci' }) }),
    ).toThrow(/bitmemiş/);
    // Başka sunucudaki turnuva bu sunucunun sınırını etkilemez.
    expect(() =>
      service.create({ guildId: GUILD_B, actorId: ORGANIZER, form: form({ name: 'İkinci' }) }),
    ).not.toThrow();
    t.repos.tournaments.cancel(GUILD_A, first.id, 'deneme');
    expect(() =>
      service.create({ guildId: GUILD_A, actorId: ORGANIZER, form: form({ name: 'İkinci' }) }),
    ).not.toThrow();
  });

  it('sınır transaction içinde de kontrol edilir (servis kontrolü atlansa bile)', () => {
    const data = { name: 'A', maxParticipants: 4, createdBy: ORGANIZER };
    expect(t.repos.transactions.createTournament(GUILD_A, data, 1).ok).toBe(true);
    expect(t.repos.transactions.createTournament(GUILD_A, { ...data, name: 'B' }, 1)).toEqual({
      ok: false,
      reason: 'aktif_turnuva_var',
    });
  });

  it('başka sunucuda aynı ad serbesttir', () => {
    service.create({ guildId: GUILD_A, actorId: ORGANIZER, form: form() });
    const other = service.create({ guildId: GUILD_B, actorId: ORGANIZER, form: form() });
    expect(other.guildId).toBe(GUILD_B);
    expect(t.repos.tournaments.findById(GUILD_A, other.id)).toBeUndefined();
  });

  it('iptal edilmiş turnuvanın adı yeniden kullanılabilir', () => {
    const first = service.create({ guildId: GUILD_A, actorId: ORGANIZER, form: form() });
    t.repos.tournaments.cancel(GUILD_A, first.id, 'deneme');
    expect(() =>
      service.create({ guildId: GUILD_A, actorId: ORGANIZER, form: form() }),
    ).not.toThrow();
  });

  it('geçersiz formda hiçbir şey yazılmaz', () => {
    expect(() =>
      service.create({
        guildId: GUILD_A,
        actorId: ORGANIZER,
        form: form({ maxParticipants: '1' }),
      }),
    ).toThrow(UserError);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM tournaments').get().n).toBe(0);
    expect(auditRows()).toEqual([]);
  });
});
