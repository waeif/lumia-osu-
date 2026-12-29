import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LEFTOVER_WINDOW_MS,
  LOBBY_CANCEL_REASONS,
  createLobbyManager,
} from '../../src/services/lobbyManager.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';
import {
  JOIN_TIMEOUT_MS,
  REJOIN_TIMEOUT_MS,
  SETTLE_MS,
  VOTE_TIMEOUT_MS,
} from '../../src/services/lobbyMachine.js';
import { createRankedMatchService } from '../../src/services/rankedMatchService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { createFakeTransport } from '../helpers/fakeLobby.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';

let t, transport, manager, views, p, logger;
beforeEach(() => {
  vi.useFakeTimers();
  t = createTestDb();
  p = [1, 2, 3, 4].map((n) => linkedPlayer(t, n));
  for (const [name, elo, beatmapId] of [
    ['Kolay', 800, 1],
    ['Orta', 1000, 2],
  ]) {
    t.repos.transactions.createPool(GUILD_A, {
      name,
      elo,
      createdBy: 'admin',
      maps: [{ slot: 'NM1', beatmapId, artist: 'a', title: 't', version: 'v', stars: 5 }],
    });
  }
  transport = createFakeTransport();
  views = [];
  logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  manager = makeManager();
});
afterEach(() => {
  manager.stop();
  t.close();
  vi.useRealTimers();
});

function makeManager(maxLobbies = 4, random = () => 0) {
  return createLobbyManager({
    repos: t.repos,
    ranked: createRankedMatchService({ repos: t.repos }),
    transport,
    maxLobbies,
    publish: (guildId, matchId, view) => views.push({ matchId, ...view }),
    random,
    logger,
  });
}

const match1v1 = (a = p[0], b = p[1]) => seedRankedMatch(t, GUILD_A, '1v1', [[a.id], [b.id]]);
const lastView = (matchId) => views.filter((v) => v.matchId === matchId).at(-1);
const dbMatch = (id) => t.repos.rankedMatches.findById(GUILD_A, id);
const joined = (name) => ({ type: 'joined', name, slot: 1, team: null });

describe('lobi akışı (sahte lobi)', () => {
  it('eşleşme → lobi açılır → davet → herkes gelir → oylama → roll → hazır; her adım Discord’a', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    expect(transport.creating[0].title).toBe(`Lumia #${id}: oyuncu1 vs oyuncu2`);
    expect(lastView(id).phase).toBe('olusturuluyor');

    const lobbyId = await transport.confirmCreate();
    const channel = `#mp_${lobbyId}`;
    expect(dbMatch(id)).toMatchObject({ status: 'devam_ediyor', lobbyId });
    expect(transport.textsOf(channel).slice(0, 3)).toEqual([
      '!mp set 0 3 2',
      '!mp invite oyuncu1',
      '!mp invite oyuncu2',
    ]);
    expect(lastView(id)).toMatchObject({ phase: 'katilma', lobbyId });

    transport.bancho(lobbyId, joined('oyuncu1'));
    expect(lastView(id).joinedPlayerIds).toEqual([p[0].id]);
    transport.bancho(lobbyId, joined('oyuncu2'));
    expect(lastView(id).phase).toBe('havuz_oylama');
    expect(lastView(id).choices.map((c) => c.name)).toEqual(['Orta', 'Kolay']);

    transport.chat(lobbyId, 'oyuncu1', '2');
    transport.chat(lobbyId, 'oyuncu2', '2');
    expect(dbMatch(id)).toMatchObject({ mapPoolName: 'Kolay', mapPoolElo: 800 });

    // Roll'u Lumia atar (sahte rastgele hep 0: 1 - 1 eşit → 1 - 2).
    expect(dbMatch(id)).toMatchObject({ team1Roll: 1, team2Roll: 2, firstPickTeam: 2 });
    // Havuzda tek map var: ban yok, ilk pick roll'u kazananda.
    expect(lastView(id)).toMatchObject({
      phase: 'pick',
      turn: 2,
      firstPickTeam: 2,
      rolls: { 1: 1, 2: 2 },
    });
    expect(manager.counts()).toEqual({ active: 1, waiting: 0 });

    // Faz 9: 4 map oynanır, skor BanchoBot'tan okunur; sonuç ve ELO otomatik yazılır.
    for (const picker of ['oyuncu2', 'oyuncu1', 'oyuncu2', 'oyuncu1']) {
      transport.chat(lobbyId, picker, 'NM1');
      transport.bancho(lobbyId, { type: 'allReady' });
      transport.bancho(lobbyId, { type: 'matchStarted' });
      transport.bancho(lobbyId, {
        type: 'playerFinished',
        name: 'oyuncu1',
        score: 100,
        passed: true,
      });
      transport.bancho(lobbyId, {
        type: 'playerFinished',
        name: 'oyuncu2',
        score: 900,
        passed: true,
      });
      transport.bancho(lobbyId, { type: 'matchFinished' });
      vi.advanceTimersByTime(SETTLE_MS);
    }
    expect(transport.textsOf(channel)).toContain('!mp map 1 0');
    expect(transport.textsOf(channel)).toContain(
      'NM1: oyuncu1 100 - 900 oyuncu2 → oyuncu1 (0) - oyuncu2 (3)',
    );
    expect(dbMatch(id)).toMatchObject({
      status: 'tamamlandi',
      winnerTeam: 2,
      team1Score: 0,
      team2Score: 4,
      resultType: 'skor',
      confirmedBy: 'lumia',
    });
    expect(t.repos.ratings.getOrDefault(GUILD_A, p[1].id, '1v1').elo).toBeGreaterThan(STARTING_ELO);
    expect(t.repos.ratings.getOrDefault(GUILD_A, p[0].id, '1v1').elo).toBeLessThan(STARTING_ELO);
    expect(lastView(id)).toMatchObject({ phase: 'bitti', score: { 1: 0, 2: 4 } });
    expect(transport.closed).toEqual([channel]);
    expect(manager.counts().active).toBe(0);
  });

  it('maç Discord’dan bitince (iptal, 24 saat) lobi kapanır, slot boşalır', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    const lobbyId = await transport.confirmCreate();
    manager.matchEnded(GUILD_A, id);
    expect(transport.closed).toEqual([`#mp_${lobbyId}`]);
    expect(manager.counts().active).toBe(0);
  });

  it('maç sırasında çıkan oyuncu 3 dk dönmezse hükmen kaybeder', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    const lobbyId = await transport.confirmCreate();
    transport.bancho(lobbyId, joined('oyuncu1'));
    transport.bancho(lobbyId, joined('oyuncu2'));
    transport.bancho(lobbyId, { type: 'left', name: 'oyuncu1' });
    vi.advanceTimersByTime(VOTE_TIMEOUT_MS); // aşama zamanlayıcısı ayrı çalışmaya devam eder
    expect(lastView(id).phase).toBe('pick');
    vi.advanceTimersByTime(REJOIN_TIMEOUT_MS - VOTE_TIMEOUT_MS);
    expect(dbMatch(id)).toMatchObject({
      status: 'tamamlandi',
      winnerTeam: 2,
      resultType: 'hukmen',
    });
  });

  it('3 dk içinde gelmeyen hükmen kaybeder: maç tamamlandı (hükmen), ELO uygulanır, lobi kapanır', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    const lobbyId = await transport.confirmCreate();
    transport.bancho(lobbyId, joined('oyuncu2'));
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS);
    expect(dbMatch(id)).toMatchObject({
      status: 'tamamlandi',
      winnerTeam: 2,
      team1Score: 0,
      team2Score: 1,
      resultType: 'hukmen',
      confirmedBy: 'lumia',
    });
    expect(t.repos.ratings.getOrDefault(GUILD_A, p[1].id, '1v1').elo).toBeGreaterThan(STARTING_ELO);
    expect(transport.closed).toEqual([`#mp_${lobbyId}`]);
    expect(manager.counts().active).toBe(0);
  });

  it('iki taraf da gelmezse maç iptal, ELO değişmez', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    await transport.confirmCreate();
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS);
    expect(dbMatch(id).status).toBe('iptal');
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM rating_history').get().n).toBe(0);
  });

  it('oylama süresi dolunca rastgele seçilir (sahte rastgele)', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    const lobbyId = await transport.confirmCreate();
    transport.bancho(lobbyId, joined('oyuncu1'));
    transport.bancho(lobbyId, joined('oyuncu2'));
    vi.advanceTimersByTime(VOTE_TIMEOUT_MS);
    expect(dbMatch(id).mapPoolName).toBe('Orta'); // random () => 0 → ilk seçenek
    expect(lastView(id).phase).toBe('pick');
  });
});

describe('açık kalan lobiler', () => {
  it('bot kapanırken açık lobi kapatılır; yeniden açılınca son lobiler temizlenir', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    const lobbyId = await transport.confirmCreate();
    manager.closeLeftovers(); // süren maçın lobisine dokunmaz
    expect(transport.closed).toEqual([]);
    expect(manager.stop()).toBe(1);
    expect(transport.closed).toEqual([`#mp_${lobbyId}`]);
    expect(manager.stop()).toBe(0);

    transport.closed.length = 0;
    manager = makeManager();
    manager.closeLeftovers();
    expect(transport.closed).toEqual([`#mp_${lobbyId}`]);

    transport.closed.length = 0;
    vi.advanceTimersByTime(LEFTOVER_WINDOW_MS + 60_000);
    manager.closeLeftovers();
    expect(transport.closed).toEqual([]); // 24 saatten eski
  });
});

describe('eşzamanlı lobi sınırı (OSU_IRC_MAX_LOBBIES)', () => {
  it('sınır dolunca maç sıraya girer; yer açılınca lobisi açılır', async () => {
    manager.stop();
    manager = makeManager(1);
    const first = match1v1(p[0], p[1]);
    const second = match1v1(p[2], p[3]);
    manager.enqueue({ guildId: GUILD_A, matchId: first });
    manager.enqueue({ guildId: GUILD_A, matchId: second });
    expect(transport.creating).toHaveLength(1);
    expect(lastView(second)).toMatchObject({ phase: 'sirada', queuePosition: 1 });
    expect(manager.counts()).toEqual({ active: 1, waiting: 1 });

    await transport.confirmCreate();
    manager.matchEnded(GUILD_A, first);
    expect(transport.creating.map((c) => c.title)).toEqual([
      `Lumia #${second}: oyuncu3 vs oyuncu4`,
    ]);
  });
});

describe('lobisiz kalan maç iptal edilir (Faz 9: /mac sonuc yok)', () => {
  it('bağlantı yoksa lobi denenmez; maç iptal, ELO değişmez', () => {
    transport.setAvailable(false);
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    expect(transport.creating).toHaveLength(0);
    expect(dbMatch(id)).toMatchObject({
      status: 'iptal',
      cancelReason: LOBBY_CANCEL_REASONS.unavailable,
    });
    expect(lastView(id).phase).toBe('bitti');
  });

  it('lobi açılamazsa maç iptal, slot boşalır', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    await transport.failCreate();
    expect(dbMatch(id)).toMatchObject({
      status: 'iptal',
      cancelReason: LOBBY_CANCEL_REASONS.createFailed,
    });
    expect(manager.counts().active).toBe(0);
  });

  it('bağlantı lobi sürerken koparsa kimse hükmen kaybetmez; maç iptal, lobi kapatılır', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    const lobbyId = await transport.confirmCreate();
    transport.disconnect();
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS * 2);
    expect(dbMatch(id)).toMatchObject({
      status: 'iptal',
      cancelReason: LOBBY_CANCEL_REASONS.disconnected,
    });
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM rating_history').get().n).toBe(0);
    expect(transport.closed).toEqual([`#mp_${lobbyId}`]);
    expect(manager.counts()).toEqual({ active: 0, waiting: 0 });
  });

  it('readiness: bağlantı ve havuz gerekir', () => {
    expect(manager.readiness(GUILD_A)).toBeNull();
    expect(manager.readiness(GUILD_B).what).toContain('map havuzu yok');
    transport.setAvailable(false);
    expect(manager.readiness(GUILD_A).what).toContain('osu!’ya bağlı değil');
  });

  it('lobi açılırken maç Discord’dan biterse açılan lobi hemen kapatılır', async () => {
    const id = match1v1();
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    manager.matchEnded(GUILD_A, id);
    const lobbyId = await transport.confirmCreate();
    expect(transport.closed).toEqual([`#mp_${lobbyId}`]);
    expect(transport.textsOf(`#mp_${lobbyId}`)).toEqual([]);
  });

  it('bitmiş maça lobi açılmaz; aynı maç iki kez sıraya girmez', () => {
    const id = match1v1();
    t.repos.transactions.cancelRankedMatch(GUILD_A, { matchId: id, reason: 'x', actorId: 'x' });
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    expect(transport.creating).toHaveLength(0);
    const other = match1v1(p[2], p[3]);
    manager.enqueue({ guildId: GUILD_A, matchId: other });
    manager.enqueue({ guildId: GUILD_A, matchId: other });
    expect(transport.creating).toHaveLength(1);
  });
});

describe('beklenmeyen hata', () => {
  it('lobi olayında hata: o maç iptal, lobi kapanır; diğer lobi sürer, hata dışarı çıkmaz', async () => {
    const id = match1v1();
    const otherId = match1v1(p[2], p[3]);
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    manager.enqueue({ guildId: GUILD_A, matchId: otherId });
    const lobbyId = await transport.confirmCreate();
    const otherLobby = await transport.confirmCreate();
    transport.bancho(lobbyId, joined('oyuncu1'));
    // Bozuk olay durum makinesinde istisna fırlatır.
    expect(() => transport.bancho(lobbyId, null)).not.toThrow();
    expect(logger.error).toHaveBeenCalledOnce();
    expect(dbMatch(id).status).toBe('iptal');
    expect(transport.closed).toEqual([`#mp_${lobbyId}`]);
    transport.bancho(otherLobby, joined('oyuncu3'));
    expect(lastView(otherId).joinedPlayerIds).toEqual([p[2].id]);
    expect(dbMatch(otherId).status).toBe('devam_ediyor');
  });

  it('lobi açılırken hata: maç iptal edilir, yer boşalır', async () => {
    const id = match1v1();
    vi.spyOn(t.repos.mapPools, 'listForMatching').mockImplementationOnce(() => {
      throw new Error('veritabanı kilitli');
    });
    manager.enqueue({ guildId: GUILD_A, matchId: id });
    await Promise.resolve();
    await Promise.resolve();
    expect(dbMatch(id).status).toBe('iptal');
    expect(manager.counts()).toEqual({ active: 0, waiting: 0 });
  });
});
