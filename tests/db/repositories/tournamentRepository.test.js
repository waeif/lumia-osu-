import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, GUILD_A, GUILD_B } from '../../helpers/db.js';

const ORGANIZER = '100000000000000001';
const NOW = '2026-12-16T12:00:00.000Z';

let t, tournaments;
beforeEach(() => {
  t = createTestDb();
  tournaments = t.repos.tournaments;
});
afterEach(() => t.close());

/** @param {Partial<import('../../../src/db/repositories/tournamentRepository.js').NewTournament>} [data] */
const create = (data = {}, guildId = GUILD_A) =>
  tournaments.create(guildId, {
    name: 'Kış Kupası',
    maxParticipants: 16,
    createdBy: ORGANIZER,
    ...data,
  });

describe('tournamentRepository.create / findById', () => {
  it('turnuvayı varsayılanlarla oluşturur', () => {
    const id = create({ description: 'Açıklama', bestOf: 5, rankMin: 1000, rankMax: 50000 });
    expect(tournaments.findById(GUILD_A, id)).toMatchObject({
      id,
      guildId: GUILD_A,
      name: 'Kış Kupası',
      description: 'Açıklama',
      status: 'kayit_acik',
      maxParticipants: 16,
      bestOf: 5,
      rankMin: 1000,
      rankMax: 50000,
      createdBy: ORGANIZER,
      championPlayerId: null,
      startedAt: null,
    });
  });

  it('aynı sunucuda aynı adla aktif turnuva varsa null döner', () => {
    create();
    expect(create()).toBeNull();
    expect(create({}, GUILD_B)).toEqual(expect.any(Number));
  });

  it('başka sunucunun turnuvasını göstermez', () => {
    const id = create();
    expect(tournaments.findById(GUILD_B, id)).toBeUndefined();
  });
});

describe('tournamentRepository.listForAutocomplete', () => {
  it('duruma ve ada göre süzer, yalnızca kendi sunucusunu gösterir', () => {
    const open = create({ name: 'Kış Kupası' });
    const closed = create({ name: 'Yaz Kupası' });
    tournaments.transitionStatus(GUILD_A, closed, 'kayit_acik', 'kayit_kapali', NOW);
    create({ name: 'Kış Kupası B' }, GUILD_B);

    expect(tournaments.listForAutocomplete(GUILD_A, 'kayit_acik')).toEqual([
      { id: open, name: 'Kış Kupası', status: 'kayit_acik' },
    ]);
    expect(tournaments.listForAutocomplete(GUILD_A, ['kayit_acik', 'kayit_kapali'], 'yaz')).toEqual(
      [{ id: closed, name: 'Yaz Kupası', status: 'kayit_kapali' }],
    );
  });

  it('% ve _ karakterlerini joker olarak değil metin olarak arar', () => {
    create({ name: '100% Kupa' });
    create({ name: '1000 Kupa' });
    expect(tournaments.listForAutocomplete(GUILD_A, 'kayit_acik', '100%')).toHaveLength(1);
    expect(tournaments.listForAutocomplete(GUILD_A, 'kayit_acik', '_')).toHaveLength(0);
  });

  it.each(['kış', 'KIŞ', 'kis', 'Kis', 'KUPASI'])(
    'Türkçe harf ve büyük/küçük harf duyarsız: "%s" → Kış Kupası',
    (query) => {
      const id = create({ name: 'Kış Kupası' });
      create({ name: 'Yaz Turnuvası' });
      expect(tournaments.listForAutocomplete(GUILD_A, 'kayit_acik', query)).toEqual([
        { id, name: 'Kış Kupası', status: 'kayit_acik' },
      ]);
    },
  );

  it('"izmir" ve "IZMIR" → İzmir Ligi', () => {
    const id = create({ name: 'İzmir Ligi' });
    for (const query of ['izmir', 'IZMIR', 'İzmir']) {
      expect(
        tournaments.listForAutocomplete(GUILD_A, 'kayit_acik', query).map((t) => t.id),
      ).toEqual([id]);
    }
  });

  it('en fazla 25 sonuç döndürür', () => {
    for (let i = 0; i < 30; i++) create({ name: `Turnuva ${i}` });
    expect(tournaments.listForAutocomplete(GUILD_A, 'kayit_acik')).toHaveLength(25);
  });
});

describe('tournamentRepository.transitionStatus', () => {
  it('durum beklenen değerdeyse değiştirir ve zamanları yazar', () => {
    const id = create();
    expect(tournaments.transitionStatus(GUILD_A, id, 'kayit_acik', 'devam_ediyor', NOW)).toBe(true);
    expect(tournaments.findById(GUILD_A, id)).toMatchObject({
      status: 'devam_ediyor',
      startedAt: NOW,
      finishedAt: null,
    });

    const later = '2026-12-16T15:00:00.000Z';
    tournaments.transitionStatus(GUILD_A, id, 'devam_ediyor', 'tamamlandi', later);
    expect(tournaments.findById(GUILD_A, id)).toMatchObject({
      status: 'tamamlandi',
      startedAt: NOW,
      finishedAt: later,
    });
  });

  it('aynı geçiş iki kez denenirse yalnızca ilki başarılı olur (çift tıklama / yarış)', () => {
    const id = create();
    const from = ['kayit_acik', 'kayit_kapali'];
    expect(tournaments.transitionStatus(GUILD_A, id, from, 'devam_ediyor', NOW)).toBe(true);
    expect(tournaments.transitionStatus(GUILD_A, id, from, 'devam_ediyor', NOW)).toBe(false);
  });

  it('başka sunucudan durum değiştirilemez', () => {
    const id = create();
    expect(tournaments.transitionStatus(GUILD_B, id, 'kayit_acik', 'kayit_kapali', NOW)).toBe(
      false,
    );
    expect(tournaments.findById(GUILD_A, id).status).toBe('kayit_acik');
  });
});

describe('tournamentRepository.setAnnouncement / cancel', () => {
  it('duyuru mesajını saklar', () => {
    const id = create();
    expect(
      tournaments.setAnnouncement(GUILD_A, id, '500000000000000001', '600000000000000001'),
    ).toBe(true);
    expect(tournaments.findById(GUILD_A, id)).toMatchObject({
      announcementChannelId: '500000000000000001',
      announcementMessageId: '600000000000000001',
    });
  });

  it('bitmemiş turnuvayı iptal eder, iptal edilmişi tekrar iptal etmez', () => {
    const id = create();
    expect(tournaments.cancel(GUILD_A, id, 'Yeterli katılım yok', NOW)).toBe(true);
    expect(tournaments.findById(GUILD_A, id)).toMatchObject({
      status: 'iptal',
      cancelReason: 'Yeterli katılım yok',
      finishedAt: NOW,
    });
    expect(tournaments.cancel(GUILD_A, id, null, NOW)).toBe(false);
  });

  it('tamamlanmış turnuva iptal edilemez', () => {
    const id = create();
    tournaments.transitionStatus(GUILD_A, id, 'kayit_acik', 'devam_ediyor', NOW);
    tournaments.transitionStatus(GUILD_A, id, 'devam_ediyor', 'tamamlandi', NOW);
    expect(tournaments.cancel(GUILD_A, id, null, NOW)).toBe(false);
  });

  it('iptal edilen turnuvanın adı yeniden kullanılabilir', () => {
    const id = create();
    tournaments.cancel(GUILD_A, id, null, NOW);
    expect(create()).toEqual(expect.any(Number));
  });
});
