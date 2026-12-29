import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/lib/errors.js';
import { OsuApiError } from '../../src/services/osuApi.js';
import { createTournamentService, isRankAllowed } from '../../src/services/tournamentService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const ORGANIZER = '300000000000000001';
const ME = '300000000000000010';

const profile = (osuUserId, rank) => ({
  osuUserId,
  username: `oyuncu${osuUserId}`,
  countryCode: 'TR',
  rank,
  pp: 5000,
  avatarUrl: null,
});

let t, osuApi, service, logger;
beforeEach(() => {
  t = createTestDb();
  osuApi = { getUser: vi.fn(async (id) => profile(Number(id), 5000)) };
  logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  service = createTournamentService({ repos: t.repos, osuApi, now: () => NOW, logger });
});
afterEach(() => t.close());

/** Bağlı oyuncu; `syncedAgoMs` kadar önce osu! bilgisi alınmış. */
function linkedPlayer(discordId, { osuUserId = 1000, rank = 5000, syncedAgoMs = 0 } = {}) {
  const player = t.repos.players.getOrCreate(discordId);
  t.repos.players.linkOsuAccount(
    player.id,
    profile(osuUserId, rank),
    new Date(NOW - syncedAgoMs).toISOString(),
  );
  return t.repos.players.findById(player.id);
}

function tournament({
  guildId = GUILD_A,
  maxParticipants = 4,
  rankMin = null,
  rankMax = null,
} = {}) {
  const id = t.repos.tournaments.create(guildId, {
    name: `Kupa ${Math.random()}`,
    maxParticipants,
    rankMin,
    rankMax,
    createdBy: ORGANIZER,
  });
  return id;
}

/** Hata mesajını doğrular: UserError ve beklenen metin. */
async function expectJoinError(promise, text) {
  const error = await promise.catch((e) => e);
  expect(error).toBeInstanceOf(UserError);
  expect(error.what).toMatch(text);
  expect(error.next).toBeTruthy();
}

const join = (tournamentId, discordId = ME, extra = {}) =>
  service.join({ guildId: GUILD_A, discordId, tournamentId, ...extra });

describe('isRankAllowed', () => {
  const range = { rankMin: 1000, rankMax: 5000 };
  it('aralık yoksa herkes uygun (rank olmasa bile)', () => {
    expect(isRankAllowed(null, { rankMin: null, rankMax: null })).toBe(true);
  });
  it('sınırlar dahil', () => {
    expect(isRankAllowed(1000, range)).toBe(true);
    expect(isRankAllowed(5000, range)).toBe(true);
    expect(isRankAllowed(999, range)).toBe(false);
    expect(isRankAllowed(5001, range)).toBe(false);
    expect(isRankAllowed(null, range)).toBe(false);
  });
});

describe('join — ret durumları', () => {
  it('osu! hesabı bağlı değilse ilk adımı söyler', async () => {
    const id = tournament();
    await expectJoinError(join(id), /osu! hesabını bağlamalısın/);
    t.repos.players.getOrCreate(ME); // oyuncu kaydı var ama bağlı değil
    const error = await join(id).catch((e) => e);
    expect(error.next).toContain('/hesap bagla');
  });

  it('turnuva yoksa veya başka sunucunun turnuvasıysa bulunamadı', async () => {
    linkedPlayer(ME);
    await expectJoinError(join(999), /bulunamadı/);
    const otherGuild = tournament({ guildId: GUILD_B });
    await expectJoinError(join(otherGuild), /bulunamadı/);
    expect(t.repos.participants.count(GUILD_B, otherGuild)).toBe(0);
  });

  it('kayıt kapalıysa reddeder', async () => {
    linkedPlayer(ME);
    const id = tournament();
    t.repos.tournaments.transitionStatus(GUILD_A, id, 'kayit_acik', 'kayit_kapali');
    await expectJoinError(join(id), /kaydı açık değil/);
  });

  it('kontenjan doluysa osu!’ya hiç sormadan reddeder', async () => {
    const id = tournament({ maxParticipants: 2 });
    for (const [i, discordId] of ['300000000000000021', '300000000000000022'].entries()) {
      await join(id, linkedPlayer(discordId, { osuUserId: 2000 + i }).discordId);
    }
    linkedPlayer(ME, { syncedAgoMs: 60 * 60_000 }); // önbellek eski
    osuApi.getUser.mockClear();
    await expectJoinError(join(id), /kontenjanı dolu/);
    expect(osuApi.getUser).not.toHaveBeenCalled();
  });

  it('aynı kişi iki kez kayıt olamaz', async () => {
    linkedPlayer(ME);
    const id = tournament();
    await join(id);
    await expectJoinError(join(id), /zaten kayıtlısın/);
    expect(t.repos.participants.count(GUILD_A, id)).toBe(1);
  });

  it('aynı anda iki basış: yalnızca biri kaydedilir', async () => {
    linkedPlayer(ME, { syncedAgoMs: 60 * 60_000 }); // ikisi de osu! isteği bekleyecek
    const id = tournament();
    const results = await Promise.allSettled([join(id), join(id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected').reason.what).toMatch(/zaten kayıtlısın/);
    expect(t.repos.participants.count(GUILD_A, id)).toBe(1);
  });

  it('osu! beklenirken son yer dolarsa transaction kontenjanı korur', async () => {
    const id = tournament({ maxParticipants: 2 });
    await join(id, linkedPlayer('300000000000000021', { osuUserId: 2001 }).discordId);
    const rival = linkedPlayer('300000000000000022', { osuUserId: 2002 });
    linkedPlayer(ME, { syncedAgoMs: 60 * 60_000 });
    osuApi.getUser.mockImplementationOnce(async (osuId) => {
      // Biz osu! yanıtını beklerken başka biri son yeri alır.
      t.repos.participants.add(GUILD_A, id, rival.id, 100);
      return profile(Number(osuId), 5000);
    });
    await expectJoinError(join(id), /kontenjanı dolu/);
    expect(t.repos.participants.count(GUILD_A, id)).toBe(2);
  });
});

describe('join — rank', () => {
  it('önbellek tazeyse osu!’ya sormaz, kayıtlı rank’ı yazar', async () => {
    const me = linkedPlayer(ME, { rank: 1234, syncedAgoMs: 60_000 });
    const beforeFetch = vi.fn();
    const id = tournament();
    const result = await join(id, ME, { beforeFetch });

    expect(osuApi.getUser).not.toHaveBeenCalled();
    expect(beforeFetch).not.toHaveBeenCalled();
    expect(result.participantCount).toBe(1);
    expect(result.tournament.id).toBe(id);
    const [row] = t.repos.participants.listForSeeding(GUILD_A, id);
    expect(row).toMatchObject({ playerId: me.id, osuRankAtJoin: 1234 });
  });

  it('önbellek eskiyse güncel rank’ı alır ve profili günceller', async () => {
    const me = linkedPlayer(ME, { rank: 9999, syncedAgoMs: 10 * 60_000 });
    osuApi.getUser.mockResolvedValueOnce(profile(1000, 777));
    const beforeFetch = vi.fn();
    const id = tournament();
    await join(id, ME, { beforeFetch });

    expect(beforeFetch).toHaveBeenCalledOnce();
    expect(osuApi.getUser).toHaveBeenCalledWith('1000');
    expect(t.repos.players.findById(me.id).osuRank).toBe(777);
    expect(t.repos.participants.listForSeeding(GUILD_A, id)[0].osuRankAtJoin).toBe(777);
  });

  it('rank aralıktaysa katılır, dışındaysa rank’ı ve aralığı söyleyerek reddeder', async () => {
    const id = tournament({ rankMin: 1000, rankMax: 50000 });
    linkedPlayer(ME, { rank: 1000 });
    await expect(join(id)).resolves.toMatchObject({ participantCount: 1 });

    linkedPlayer('300000000000000030', { osuUserId: 3000, rank: 60000 });
    await expectJoinError(
      join(id, '300000000000000030'),
      /#60\.000.*aralığında değil.*#1\.000 – #50\.000/,
    );
  });

  it('rank aralıklı turnuvada rank’ı olmayan oyuncu reddedilir', async () => {
    const id = tournament({ rankMin: 1, rankMax: 100 });
    linkedPlayer(ME, { rank: null });
    await expectJoinError(join(id), /global rank'ı yok/);
  });

  it('rank aralıklı turnuvada osu! yanıt vermezse katılım reddedilir', async () => {
    const id = tournament({ rankMin: 1, rankMax: 100000 });
    linkedPlayer(ME, { rank: 50, syncedAgoMs: 60 * 60_000 });
    osuApi.getUser.mockRejectedValueOnce(new OsuApiError('unavailable', 'kapalı'));
    await expectJoinError(join(id), /osu! şu an yanıt vermiyor/);
    expect(t.repos.participants.count(GUILD_A, id)).toBe(0);
  });

  it('aralıksız turnuvada osu! yanıt vermezse son kayıtlı rank ile katılır', async () => {
    const id = tournament();
    linkedPlayer(ME, { rank: 4321, syncedAgoMs: 60 * 60_000 });
    osuApi.getUser.mockRejectedValueOnce(new OsuApiError('unavailable', 'kapalı'));
    await join(id);
    expect(t.repos.participants.listForSeeding(GUILD_A, id)[0].osuRankAtJoin).toBe(4321);
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it('osu! dışı bir hata yutulmaz', async () => {
    const id = tournament();
    linkedPlayer(ME, { syncedAgoMs: 60 * 60_000 });
    osuApi.getUser.mockRejectedValueOnce(new Error('programlama hatası'));
    await expect(join(id)).rejects.toThrow('programlama hatası');
  });
});

describe('leave', () => {
  const leave = (tournamentId, discordId = ME) =>
    service.leave({ guildId: GUILD_A, discordId, tournamentId });

  it('kayıt açıkken ayrılır, güncel sayıyı döndürür; yeniden katılabilir', async () => {
    const id = tournament();
    linkedPlayer(ME);
    await join(id);
    expect(leave(id)).toMatchObject({ participantCount: 0, tournament: { id } });
    await expect(join(id)).resolves.toMatchObject({ participantCount: 1 });
  });

  it('osu! hesabı sonradan kaldırılmış oyuncu da ayrılabilir', async () => {
    const id = tournament();
    const me = linkedPlayer(ME);
    await join(id);
    t.repos.players.unlinkOsuAccount(me.id);
    expect(leave(id).participantCount).toBe(0);
  });

  it('kayıtlı değilse (hiç oyuncu kaydı olmasa bile) bunu söyler', () => {
    const id = tournament();
    expect(() => leave(id)).toThrow(/kayıtlı değilsin/);
    linkedPlayer(ME);
    expect(() => leave(id)).toThrow(/kayıtlı değilsin/);
  });

  it.each(['kayit_kapali', 'devam_ediyor'])('%s durumunda ayrılamaz, kayıt kalır', async (to) => {
    const id = tournament();
    const me = linkedPlayer(ME);
    await join(id);
    t.repos.tournaments.transitionStatus(GUILD_A, id, 'kayit_acik', to);
    expect(() => leave(id)).toThrow(/Kayıt kapandığı için/);
    expect(t.repos.participants.isParticipant(GUILD_A, id, me.id)).toBe(true);
  });

  it('turnuva yoksa veya başka sunucudaysa bulunamadı', async () => {
    expect(() => leave(999)).toThrow(/bulunamadı/);
    const other = tournament({ guildId: GUILD_B });
    expect(() => leave(other)).toThrow(/bulunamadı/);
  });

  it('başka oyuncunun kaydına dokunmaz', async () => {
    const id = tournament();
    linkedPlayer(ME);
    const rival = linkedPlayer('300000000000000040', { osuUserId: 4000 });
    await join(id);
    await join(id, rival.discordId);
    leave(id);
    expect(t.repos.participants.isParticipant(GUILD_A, id, rival.id)).toBe(true);
  });
});

describe('listParticipants', () => {
  async function fill(id, n) {
    for (let i = 0; i < n; i++) {
      await join(
        id,
        linkedPlayer(`3000000000000001${String(i).padStart(2, '0')}`, { osuUserId: 5000 + i })
          .discordId,
      );
    }
  }

  it('sayfa başına 10; sayfa sayısını ve toplamı verir', async () => {
    const id = tournament({ maxParticipants: 16 });
    await fill(id, 12);
    const first = service.listParticipants({ guildId: GUILD_A, tournamentId: id });
    expect(first.page).toMatchObject({ page: 1, pageCount: 2, total: 12 });
    expect(first.page.items).toHaveLength(10);
    const second = service.listParticipants({ guildId: GUILD_A, tournamentId: id, page: 2 });
    expect(second.page.items).toHaveLength(2);
    expect(second.tournament.id).toBe(id);
  });

  it('geçersiz veya fazla sayfa güvenli sınıra çekilir', async () => {
    const id = tournament({ maxParticipants: 16 });
    await fill(id, 12);
    const list = (page) =>
      service.listParticipants({ guildId: GUILD_A, tournamentId: id, page }).page.page;
    expect(list(99)).toBe(2);
    expect(list(0)).toBe(1);
    expect(list(-3)).toBe(1);
    expect(list(1.5)).toBe(1);
  });

  it('katılımcısız turnuvada tek boş sayfa', () => {
    const id = tournament();
    expect(service.listParticipants({ guildId: GUILD_A, tournamentId: id }).page).toMatchObject({
      page: 1,
      pageCount: 1,
      total: 0,
      items: [],
    });
  });

  it('başka sunucunun turnuvası bulunamaz', () => {
    const other = tournament({ guildId: GUILD_B });
    expect(() => service.listParticipants({ guildId: GUILD_A, tournamentId: other })).toThrow(
      /bulunamadı/,
    );
  });
});

describe('getInfo', () => {
  it('turnuvayı ve güncel katılımcı sayısını döndürür', async () => {
    const id = tournament();
    linkedPlayer(ME);
    await join(id);
    expect(service.getInfo({ guildId: GUILD_A, tournamentId: id })).toMatchObject({
      tournament: { id, guildId: GUILD_A },
      participantCount: 1,
    });
  });

  it('başka sunucunun turnuvası bulunamaz', () => {
    const other = tournament({ guildId: GUILD_B });
    expect(() => service.getInfo({ guildId: GUILD_A, tournamentId: other })).toThrow(/bulunamadı/);
    expect(() => service.getInfo({ guildId: GUILD_A, tournamentId: 999 })).toThrow(/bulunamadı/);
  });
});

describe('closeRegistration', () => {
  const close = (tournamentId, guildId = GUILD_A) =>
    service.closeRegistration({ guildId, actorId: ORGANIZER, tournamentId });
  const auditActions = () =>
    t.db
      .prepare('SELECT action FROM audit_log')
      .all()
      .map((r) => r.action);

  it('kaydı kapatır, denetim kaydı yazar; sonra katılma ve ayrılma reddedilir', async () => {
    const id = tournament();
    linkedPlayer(ME);
    await join(id);
    const result = close(id);

    expect(result.tournament.status).toBe('kayit_kapali');
    expect(result.participantCount).toBe(1);
    expect(auditActions()).toEqual(['turnuva_kayit_kapat']);
    expect(() => service.leave({ guildId: GUILD_A, discordId: ME, tournamentId: id })).toThrow(
      /Kayıt kapandığı/,
    );
    linkedPlayer('300000000000000060', { osuUserId: 6000 });
    await expect(join(id, '300000000000000060')).rejects.toThrow(/kaydı açık değil/);
  });

  it.each([
    ['kayit_kapali', /zaten kapalı/],
    ['devam_ediyor', /zaten başladı/],
    ['iptal', /bitti veya iptal/],
  ])('%s durumunda kapatılamaz; denetim kaydı eklenmez', (status, message) => {
    const id = tournament();
    t.repos.tournaments.transitionStatus(GUILD_A, id, 'kayit_acik', status);
    expect(() => close(id)).toThrow(message);
    expect(auditActions()).toEqual([]);
  });

  it('başka sunucunun turnuvası kapatılamaz', () => {
    const other = tournament({ guildId: GUILD_B });
    expect(() => close(other)).toThrow(/bulunamadı/);
    expect(t.repos.tournaments.findById(GUILD_B, other).status).toBe('kayit_acik');
  });
});

describe('iptal (prepareCancel / confirmCancel / discardCancel)', () => {
  let clock, cancelService, tokenNo;
  beforeEach(() => {
    clock = NOW;
    tokenNo = 0;
    cancelService = createTournamentService({
      repos: t.repos,
      osuApi,
      now: () => clock,
      logger,
      randomToken: () => `token${++tokenNo}`,
    });
  });
  const prepare = (tournamentId, extra = {}) =>
    cancelService.prepareCancel({
      guildId: GUILD_A,
      actorId: ORGANIZER,
      tournamentId,
      reason: 'Yetersiz katılım',
      ...extra,
    });
  const confirm = (token, extra = {}) =>
    cancelService.confirmCancel({ guildId: GUILD_A, actorId: ORGANIZER, token, ...extra });
  const status = (id, guildId = GUILD_A) => t.repos.tournaments.findById(guildId, id).status;

  describe('validateCancelReason (prepareCancel üzerinden)', () => {
    it.each([
      ['', /boş olamaz/],
      ['   ', /boş olamaz/],
      ['x'.repeat(201), /200 karakter/],
      ['gizli\u200bkarakter', /görünmeyen/],
    ])('"%s" reddedilir', (reason, message) => {
      expect(() => prepare(tournament(), { reason })).toThrow(message);
    });

    it('boşluklar temizlenir; 200 karakter kabul', () => {
      expect(prepare(tournament(), { reason: '  çok   az kişi  ' }).reason).toBe('çok az kişi');
      expect(prepare(tournament(), { reason: 'x'.repeat(200) }).reason).toHaveLength(200);
    });
  });

  it('1. adım veritabanını değiştirmez; onay 5 dk geçerli', () => {
    const id = tournament();
    const pending = prepare(id);
    expect(pending).toMatchObject({ token: 'token1', participantCount: 0 });
    expect(pending.expiresAt).toBe(NOW + 5 * 60_000);
    expect(status(id)).toBe('kayit_acik');
  });

  it('onaylayınca iptal eder ve sebebi saklar; onay tek kullanımlık', () => {
    const id = tournament();
    const { token } = prepare(id);
    const result = confirm(token);
    expect(result.tournament).toMatchObject({ status: 'iptal', cancelReason: 'Yetersiz katılım' });
    expect(result.reason).toBe('Yetersiz katılım');
    expect(() => confirm(token)).toThrow(/artık geçerli değil/);
  });

  it.each(['kayit_kapali', 'devam_ediyor'])('%s turnuva iptal edilebilir', (to) => {
    const id = tournament();
    t.repos.tournaments.transitionStatus(GUILD_A, id, 'kayit_acik', to);
    confirm(prepare(id).token);
    expect(status(id)).toBe('iptal');
  });

  it('bitmiş veya iptal edilmiş turnuva için onay oluşturulmaz', () => {
    const id = tournament();
    t.repos.tournaments.transitionStatus(GUILD_A, id, 'kayit_acik', 'devam_ediyor');
    t.repos.tournaments.transitionStatus(GUILD_A, id, 'devam_ediyor', 'tamamlandi');
    expect(() => prepare(id)).toThrow(/zaten bitti/);
  });

  it('onay beklerken turnuva iptal edilirse ikinci iptal yapılmaz', () => {
    const id = tournament();
    const first = prepare(id);
    // İkinci kişi bir sunucu yöneticisi (turnuvayı açan değil).
    const second = cancelService.prepareCancel({
      guildId: GUILD_A,
      actorId: '300000000000000002',
      isAdmin: true,
      tournamentId: id,
      reason: 'başka',
    });
    confirm(first.token);
    expect(() => confirm(second.token, { actorId: '300000000000000002', isAdmin: true })).toThrow(
      /zaten bitti/,
    );
    expect(t.repos.tournaments.findById(GUILD_A, id).cancelReason).toBe('Yetersiz katılım');
  });

  it('süresi dolan onay kullanılamaz', () => {
    const id = tournament();
    const { token } = prepare(id);
    clock += 5 * 60_000;
    expect(() => confirm(token)).toThrow(/artık geçerli değil/);
    expect(status(id)).toBe('kayit_acik');
  });

  it('onayı yalnızca oluşturan kişi, aynı sunucuda kullanabilir', () => {
    const id = tournament();
    const { token } = prepare(id);
    expect(() => confirm(token, { actorId: '300000000000000099' })).toThrow(/sana ait değil/);
    expect(() => confirm(token, { guildId: GUILD_B })).toThrow(/sana ait değil/);
    expect(status(id)).toBe('kayit_acik');
    expect(() => confirm(token)).not.toThrow(); // onay hâlâ sahibinde geçerli
  });

  it('aynı turnuva için yeni onay eskisini geçersiz yapar', () => {
    const id = tournament();
    const old = prepare(id, { reason: 'eski' });
    const fresh = prepare(id, { reason: 'yeni' });
    expect(() => confirm(old.token)).toThrow(/artık geçerli değil/);
    expect(confirm(fresh.token).reason).toBe('yeni');
  });

  it('vazgeçince onay silinir; başkasının onayına dokunulmaz', () => {
    const id = tournament();
    const { token } = prepare(id);
    expect(cancelService.discardCancel({ actorId: '300000000000000099', token })).toBe(false);
    expect(cancelService.discardCancel({ actorId: ORGANIZER, token })).toBe(true);
    expect(() => confirm(token)).toThrow(/artık geçerli değil/);
    expect(status(id)).toBe('kayit_acik');
  });

  it('başka sunucunun turnuvası için onay oluşturulmaz', () => {
    const other = tournament({ guildId: GUILD_B });
    expect(() => prepare(other)).toThrow(/bulunamadı/);
  });
});
