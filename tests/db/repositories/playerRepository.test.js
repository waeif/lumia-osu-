import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '../../helpers/db.js';

const DISCORD_1 = '100000000000000001';
const DISCORD_2 = '100000000000000002';
const NOW = '2026-12-16T12:00:00.000Z';

/** @returns {import('../../../src/db/repositories/playerRepository.js').OsuProfile} */
const profile = (overrides = {}) => ({
  osuUserId: 4242,
  username: 'lumia_oyuncu',
  countryCode: 'TR',
  rank: 15000,
  pp: 4321.5,
  avatarUrl: 'https://a.ppy.sh/4242',
  ...overrides,
});

let t, players;
beforeEach(() => {
  t = createTestDb();
  players = t.repos.players;
});
afterEach(() => t.close());

describe('playerRepository', () => {
  it('getOrCreate yeni oyuncu oluşturur, ikinci çağrıda aynısını döndürür', () => {
    const first = players.getOrCreate(DISCORD_1);
    expect(first).toMatchObject({ discordId: DISCORD_1, osuUserId: null, verifyAttempts: 0 });

    const second = players.getOrCreate(DISCORD_1);
    expect(second.id).toBe(first.id);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM players').get().n).toBe(1);
  });

  it('bulunamayan oyuncu için undefined döndürür', () => {
    expect(players.findByDiscordId(DISCORD_1)).toBeUndefined();
    expect(players.findById(999)).toBeUndefined();
    expect(players.findByOsuUserId(4242)).toBeUndefined();
  });

  it('doğrulama kaydı, deneme sayacı ve temizleme', () => {
    const { id } = players.getOrCreate(DISCORD_1);
    expect(
      players.setVerification(id, { code: 'LUMIA-AB12', osuUserId: 4242, expiresAt: NOW }),
    ).toBe(true);
    expect(players.incrementVerifyAttempts(id)).toBe(1);
    expect(players.incrementVerifyAttempts(id)).toBe(2);
    expect(players.findById(id)).toMatchObject({
      verifyCode: 'LUMIA-AB12',
      verifyOsuUserId: 4242,
      verifyExpiresAt: NOW,
      verifyAttempts: 2,
    });

    // Yeni kod istenince deneme sayısı sıfırlanır
    players.setVerification(id, { code: 'LUMIA-CD34', osuUserId: 4242, expiresAt: NOW });
    expect(players.findById(id).verifyAttempts).toBe(0);

    players.clearVerification(id);
    expect(players.findById(id)).toMatchObject({
      verifyCode: null,
      verifyOsuUserId: null,
      verifyExpiresAt: null,
      verifyAttempts: 0,
    });
  });

  it('osu! hesabını bağlar ve bekleyen doğrulamayı temizler', () => {
    const { id } = players.getOrCreate(DISCORD_1);
    players.setVerification(id, { code: 'LUMIA-AB12', osuUserId: 4242, expiresAt: NOW });

    expect(players.linkOsuAccount(id, profile(), NOW)).toBe(true);
    expect(players.findByOsuUserId(4242)).toMatchObject({
      id,
      osuUsername: 'lumia_oyuncu',
      osuCountryCode: 'TR',
      osuRank: 15000,
      osuPp: 4321.5,
      linkedAt: NOW,
      osuSyncedAt: NOW,
      verifyCode: null,
    });
  });

  it('bir osu! hesabı ikinci bir Discord hesabına bağlanamaz', () => {
    const p1 = players.getOrCreate(DISCORD_1);
    const p2 = players.getOrCreate(DISCORD_2);
    players.linkOsuAccount(p1.id, profile(), NOW);

    expect(players.linkOsuAccount(p2.id, profile(), NOW)).toBe(false);
    expect(players.findById(p2.id).osuUserId).toBeNull();
  });

  it('bağlantıyı kaldırır; bağlı değilse false döner', () => {
    const { id } = players.getOrCreate(DISCORD_1);
    expect(players.unlinkOsuAccount(id)).toBe(false);

    players.linkOsuAccount(id, profile(), NOW);
    expect(players.unlinkOsuAccount(id)).toBe(true);
    expect(players.findById(id)).toMatchObject({
      osuUserId: null,
      osuUsername: null,
      linkedAt: null,
    });

    // Kaldırılan hesap başka bir Discord hesabına bağlanabilir
    const other = players.getOrCreate(DISCORD_2);
    expect(players.linkOsuAccount(other.id, profile(), NOW)).toBe(true);
  });

  it('profil önbelleğini yalnızca aynı osu! hesabı bağlıysa günceller', () => {
    const { id } = players.getOrCreate(DISCORD_1);
    players.linkOsuAccount(id, profile(), NOW);
    const later = '2026-12-16T12:10:00.000Z';

    expect(players.updateOsuProfile(id, profile({ rank: 12000, pp: 5000 }), later)).toBe(true);
    expect(players.findById(id)).toMatchObject({ osuRank: 12000, osuPp: 5000, osuSyncedAt: later });

    // Başka bir osu! hesabının verisi bu oyuncuya yazılmaz
    expect(players.updateOsuProfile(id, profile({ osuUserId: 999 }), later)).toBe(false);
  });

  it('kullanıcı adındaki SQL benzeri metin veri olarak saklanır', () => {
    const { id } = players.getOrCreate(DISCORD_1);
    const tricky = "x'); DROP TABLE players; --";
    players.linkOsuAccount(id, profile({ username: tricky }), NOW);
    expect(players.findById(id).osuUsername).toBe(tricky);
  });
});
