import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, GUILD_A, GUILD_B } from '../../helpers/db.js';
import { STARTING_ELO } from '../../../src/db/repositories/ratingRepository.js';

const ORGANIZER = '100000000000000001';
const NOW = '2026-12-16T12:00:00.000Z';

let t, repos;
beforeEach(() => {
  t = createTestDb();
  repos = t.repos;
});
afterEach(() => t.close());

/** @param {number} n Discord kimliğinin son haneleri */
const player = (n) => repos.players.getOrCreate(`2000000000000000${String(n).padStart(2, '0')}`);

const tournament = (maxParticipants = 4, guildId = GUILD_A) =>
  repos.tournaments.create(guildId, {
    name: 'Kupa',
    maxParticipants,
    createdBy: ORGANIZER,
  });

describe('participantRepository.add', () => {
  it('oyuncuyu ekler; ikinci kez eklemez', () => {
    const tId = tournament();
    const p = player(1);
    expect(repos.participants.add(GUILD_A, tId, p.id, 15000, NOW)).toBe('eklendi');
    expect(repos.participants.add(GUILD_A, tId, p.id, 15000, NOW)).toBe('zaten_kayitli');
    expect(repos.participants.count(GUILD_A, tId)).toBe(1);
    expect(repos.participants.isParticipant(GUILD_A, tId, p.id)).toBe(true);
  });

  it('kontenjan dolunca reddeder', () => {
    const tId = tournament(2);
    repos.participants.add(GUILD_A, tId, player(1).id, null, NOW);
    repos.participants.add(GUILD_A, tId, player(2).id, null, NOW);
    expect(repos.participants.add(GUILD_A, tId, player(3).id, null, NOW)).toBe('kontenjan_dolu');
    expect(repos.participants.count(GUILD_A, tId)).toBe(2);
  });

  it('kayıt kapalıysa reddeder', () => {
    const tId = tournament();
    repos.tournaments.transitionStatus(GUILD_A, tId, 'kayit_acik', 'kayit_kapali', NOW);
    expect(repos.participants.add(GUILD_A, tId, player(1).id, null, NOW)).toBe('kayit_kapali');
  });

  it('başka sunucunun turnuvasına eklemez', () => {
    const tId = tournament();
    expect(repos.participants.add(GUILD_B, tId, player(1).id, null, NOW)).toBe('turnuva_yok');
    expect(repos.participants.count(GUILD_A, tId)).toBe(0);
  });
});

describe('participantRepository.remove', () => {
  it('turnuva başlamadan önce ayrılmaya izin verir', () => {
    const tId = tournament();
    const p = player(1);
    repos.participants.add(GUILD_A, tId, p.id, null, NOW);
    expect(repos.participants.remove(GUILD_A, tId, p.id)).toBe(true);
    expect(repos.participants.remove(GUILD_A, tId, p.id)).toBe(false);
  });

  it('turnuva başladıktan sonra ayrılmaya izin vermez', () => {
    const tId = tournament();
    const p = player(1);
    repos.participants.add(GUILD_A, tId, p.id, null, NOW);
    repos.tournaments.transitionStatus(GUILD_A, tId, 'kayit_acik', 'devam_ediyor', NOW);
    expect(repos.participants.remove(GUILD_A, tId, p.id)).toBe(false);
    expect(repos.participants.isParticipant(GUILD_A, tId, p.id)).toBe(true);
  });

  it('durum listesi verilirse yalnızca o durumlarda çıkarır', () => {
    const tId = tournament();
    const p = player(1);
    repos.participants.add(GUILD_A, tId, p.id, null, NOW);
    repos.tournaments.transitionStatus(GUILD_A, tId, 'kayit_acik', 'kayit_kapali', NOW);
    expect(repos.participants.remove(GUILD_A, tId, p.id, ['kayit_acik'])).toBe(false);
    expect(repos.participants.isParticipant(GUILD_A, tId, p.id)).toBe(true);
    expect(repos.participants.remove(GUILD_A, tId, p.id)).toBe(true); // varsayılan: başlamamış
  });

  it('başka sunucudan çıkarma yapılamaz', () => {
    const tId = tournament();
    const p = player(1);
    repos.participants.add(GUILD_A, tId, p.id, null, NOW);
    expect(repos.participants.remove(GUILD_B, tId, p.id)).toBe(false);
    expect(repos.participants.count(GUILD_B, tId)).toBe(0);
    expect(repos.participants.isParticipant(GUILD_B, tId, p.id)).toBe(false);
  });
});

describe('participantRepository listeleri', () => {
  it('listPage: rank sırasıyla, sayfalı, oyuncu bilgileriyle', () => {
    const tId = tournament(16);
    const ranks = [5000, null, 100, 2500, 800, 40000, 12, 900, 3000, 7000, 60000, 1];
    ranks.forEach((rank, i) => {
      const p = player(i + 1);
      repos.players.linkOsuAccount(p.id, {
        osuUserId: 1000 + i,
        username: `oyuncu${i + 1}`,
        countryCode: 'TR',
        rank,
        pp: null,
        avatarUrl: null,
      });
      repos.participants.add(GUILD_A, tId, p.id, rank, NOW);
    });

    const first = repos.participants.listPage(GUILD_A, tId, { page: 1 });
    expect(first.total).toBe(12);
    expect(first.items).toHaveLength(10);
    expect(first.items.map((r) => r.osuRankAtJoin)).toEqual([
      1, 12, 100, 800, 900, 2500, 3000, 5000, 7000, 40000,
    ]);
    expect(first.items[0]).toMatchObject({ osuUsername: 'oyuncu12', osuCountryCode: 'TR' });

    const second = repos.participants.listPage(GUILD_A, tId, { page: 2 });
    // Rank'ı olmayan oyuncu en sonda
    expect(second.items.map((r) => r.osuRankAtJoin)).toEqual([60000, null]);
  });

  it('listPage: önce sunucu ELO’su (yüksekten düşüğe), eşitlikte rank; başka sunucunun ELO’su sayılmaz', () => {
    const tId = tournament(8);
    const [a, b, c, d] = [1, 2, 3, 4].map(player);
    repos.participants.add(GUILD_A, tId, a.id, 10, NOW); // ELO yok → başlangıç
    repos.participants.add(GUILD_A, tId, b.id, 500, NOW); // başlangıç + 200
    repos.participants.add(GUILD_A, tId, c.id, 5, NOW); // başlangıç − 100
    repos.participants.add(GUILD_A, tId, d.id, 1, NOW); // yalnızca GUILD_B'de ELO 2000
    const setElo = (guildId, playerId, elo) =>
      t.db
        .prepare(
          "INSERT INTO player_ratings (guild_id, mode, player_id, elo) VALUES (?, '1v1', ?, ?)",
        )
        .run(guildId, playerId, elo);
    setElo(GUILD_A, b.id, STARTING_ELO + 200);
    setElo(GUILD_A, c.id, STARTING_ELO - 100);
    setElo(GUILD_B, d.id, 2000);

    const { items } = repos.participants.listPage(GUILD_A, tId);
    expect(items.map((r) => [r.playerId, r.elo])).toEqual([
      [b.id, STARTING_ELO + 200],
      [d.id, STARTING_ELO], // eşit ELO: rank #1
      [a.id, STARTING_ELO], // rank #10
      [c.id, STARTING_ELO - 100],
    ]);
  });

  it('listPage: seribaşı atanmışsa ELO’dan önce gelir', () => {
    const tId = tournament(4);
    const [a, b] = [1, 2].map(player);
    repos.participants.add(GUILD_A, tId, a.id, 1, NOW);
    repos.participants.add(GUILD_A, tId, b.id, 2, NOW);
    t.db
      .prepare(
        "INSERT INTO player_ratings (guild_id, mode, player_id, elo) VALUES (?, '1v1', ?, 1500)",
      )
      .run(GUILD_A, b.id);
    t.db.prepare('UPDATE tournament_participants SET seed = 1 WHERE player_id = ?').run(a.id);
    t.db.prepare('UPDATE tournament_participants SET seed = 2 WHERE player_id = ?').run(b.id);
    expect(repos.participants.listPage(GUILD_A, tId).items.map((r) => r.playerId)).toEqual([
      a.id,
      b.id,
    ]);
  });

  it('listForSeeding güncel rank ile katılım sırasına göre döner', () => {
    const tId = tournament();
    const a = player(1);
    const b = player(2);
    repos.participants.add(GUILD_A, tId, a.id, 500, '2026-12-16T10:00:00.000Z');
    repos.participants.add(GUILD_A, tId, b.id, 300, '2026-12-16T11:00:00.000Z');
    repos.players.linkOsuAccount(a.id, {
      osuUserId: 1,
      username: 'a',
      countryCode: null,
      rank: 450,
      pp: null,
      avatarUrl: null,
    });

    expect(repos.participants.listForSeeding(GUILD_A, tId)).toEqual([
      {
        playerId: a.id,
        osuRank: 450,
        osuRankAtJoin: 500,
        elo: STARTING_ELO,
        joinedAt: '2026-12-16T10:00:00.000Z',
      },
      {
        playerId: b.id,
        osuRank: null,
        osuRankAtJoin: 300,
        elo: STARTING_ELO,
        joinedAt: '2026-12-16T11:00:00.000Z',
      },
    ]);
    expect(repos.participants.listForSeeding(GUILD_B, tId)).toEqual([]);
  });

  it('listTournamentsOfPlayer: yalnızca istenen durumlar ve kendi sunucusu', () => {
    const p = player(1);
    const t1 = tournament();
    const t2 = repos.tournaments.create(GUILD_A, {
      name: 'İkinci',
      maxParticipants: 4,
      createdBy: ORGANIZER,
    });
    repos.participants.add(GUILD_A, t1, p.id, null, NOW);
    repos.participants.add(GUILD_A, t2, p.id, null, NOW);
    repos.tournaments.transitionStatus(GUILD_A, t2, 'kayit_acik', 'devam_ediyor', NOW);

    expect(
      repos.participants.listTournamentsOfPlayer(GUILD_A, p.id, ['kayit_acik', 'kayit_kapali']),
    ).toEqual([{ id: t1, name: 'Kupa', status: 'kayit_acik' }]);
    expect(repos.participants.listTournamentsOfPlayer(GUILD_B, p.id, ['kayit_acik'])).toEqual([]);
  });
});
