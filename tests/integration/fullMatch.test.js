/**
 * Baştan sona tam maç: iki oyuncu `/eslestir` yazar → kuyruk eşleştirir → Discord duyurusu →
 * osu! lobisi → katılma → havuz → roll → ban → 7 map (TB dahil) → sonuç ve ELO → /profil, /siralama,
 * /gecmis. Yalnızca dış dünya sahtedir (Discord istemcisi, osu! TCP soketi); aradaki her parça
 * gerçek koddur.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { loadCommands } from '../../src/lib/commandLoader.js';
import { createCooldowns } from '../../src/lib/cooldown.js';
import { createLobbyPublisher, createMatchAnnouncer } from '../../src/lib/matchAnnouncer.js';
import { createBanchoTransport } from '../../src/services/banchoTransport.js';
import { SETTLE_MS } from '../../src/services/lobbyMachine.js';
import { createLobbyManager } from '../../src/services/lobbyManager.js';
import { createOsuIrc } from '../../src/services/osuIrc.js';
import { createProfileService } from '../../src/services/profileService.js';
import { createQueueService } from '../../src/services/queueService.js';
import { createRankedMatchService } from '../../src/services/rankedMatchService.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';
import { createFakeBancho, LOBBY_ID } from '../helpers/fakeBancho.js';
import { fakeConnector } from '../helpers/fakeSocket.js';
import { linkedPlayer } from '../helpers/fixtures.js';

const CHANNEL_ID = '900000000000000001';
const quiet = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

let t, ctx, commands, queue, irc, lobbies, bancho, p1, p2, sent, message, logger;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-29T12:00:00Z') });
  logger = quiet();
  t = createTestDb();
  p1 = linkedPlayer(t, 1);
  p2 = linkedPlayer(t, 2);
  const slots = ['NM1', 'NM2', 'NM3', 'NM4', 'HD1', 'HD2', 'HR1', 'DT1', 'TB'];
  t.repos.transactions.createPool(GUILD_A, {
    name: 'Test 1450',
    elo: 1450,
    createdBy: 'admin',
    maps: slots.map((slot, i) => ({
      slot,
      beatmapId: 100 + i,
      artist: 'Sanatçı',
      title: `Şarkı ${slot}`,
      version: 'Insane',
      stars: 5,
    })),
  });

  // Sahte Discord: tek kanal, tek mesaj.
  sent = [];
  message = { id: '900000000000000002', edit: vi.fn(async () => {}) };
  const client = {
    channels: {
      fetch: async () => ({
        guildId: GUILD_A,
        send: async (payload) => {
          sent.push(payload);
          return message;
        },
        messages: { fetch: async () => message },
      }),
    },
  };

  const connector = fakeConnector();
  irc = createOsuIrc({
    username: 'Lumia Bot',
    password: 'gizli-irc-sifresi',
    connect: connector.connect,
    rateLimit: { limit: 1000, windowMs: 1 },
    logger,
  });
  irc.start();
  connector.last.open();
  connector.last.serverSends(':cho.ppy.sh 001 Lumia_Bot :Welcome');
  bancho = createFakeBancho(connector.last, 'Lumia_Bot');

  const ranked = createRankedMatchService({ repos: t.repos });
  lobbies = createLobbyManager({
    repos: t.repos,
    ranked,
    transport: createBanchoTransport({ irc }),
    maxLobbies: 4,
    publish: createLobbyPublisher({ client, repos: t.repos, logger }),
    random: () => 0, // roll 1–2: ilk seçim 2. takımda
    logger,
  });
  const announce = createMatchAnnouncer({ client, repos: t.repos, logger });
  queue = createQueueService({
    repos: t.repos,
    logger,
    onMatch: async (event) => {
      await announce(event);
      lobbies.enqueue(event);
    },
  });
  commands = await loadCommands();
  const osuApi = { getUser: vi.fn(async () => Promise.reject(new Error('kullanılmamalı'))) };
  ctx = {
    repos: t.repos,
    ranked,
    queue,
    lobbies,
    commands,
    profiles: createProfileService({ repos: t.repos, osuApi }),
    cooldowns: createCooldowns(),
  };
});

afterEach(() => {
  lobbies.stop();
  irc.stop();
  t.close();
  vi.useRealTimers();
});

/** Slash komutunu gerçek işleyiciden geçirir; verilen yanıtı döndürür. */
async function run(player, commandName, options = {}) {
  const interaction = {
    commandName,
    user: { id: player.discordId },
    member: { permissions: '0' },
    guildId: GUILD_A,
    channelId: CHANNEL_ID,
    deferred: false,
    replied: false,
    options: {
      getSubcommand: () => options.sub ?? null,
      getString: (name) => options[name] ?? null,
      getInteger: (name) => options[name] ?? null,
      getUser: () => null,
    },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    deferReply: vi.fn(async () => {
      interaction.deferred = true;
    }),
    editReply: vi.fn(),
    followUp: vi.fn(),
  };
  await handleCommand(interaction, commands, ctx, logger);
  return (interaction.editReply.mock.calls[0] ?? interaction.reply.mock.calls[0])[0];
}

const textOf = (payload) => JSON.stringify(payload.embeds.map((e) => e.data ?? e));
const elo = (player) => t.repos.ratings.getOrDefault(GUILD_A, player.id, '1v1').elo;
const matchRow = () => t.db.prepare('SELECT id FROM ranked_matches').all();
const flush = () => vi.advanceTimersByTimeAsync(0);

/** İki oyuncuyu kuyruktan lobiye getirir; eşleşen maçın ID'sini döndürür. */
async function openLobby() {
  await run(p1, 'eslestir', { mod: '1v1' });
  await run(p2, 'eslestir', { mod: '1v1' });
  const [event] = await queue.scan();
  await flush();
  bancho.respond();
  await flush();
  return event.matchId;
}

/** Bir mapi oynatır: hazır → başla → skorlar → bitti. */
async function playMap(score1, score2) {
  bancho.lobby('All players are ready');
  bancho.respond();
  bancho.lobby(`oyuncu1 finished playing (Score: ${score1}, PASSED).`);
  bancho.lobby(`oyuncu2 finished playing (Score: ${score2}, PASSED).`);
  bancho.lobby('The match has finished!');
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
}

describe('baştan sona tam maç', () => {
  it('kuyruk → lobi → havuz → roll → ban/pick → 3–3 → TB → sonuç, ELO ve komutlar', async () => {
    const matchId = await openLobby();

    // Duyuru: yalnızca iki oyuncu etiketlenir.
    expect(sent).toHaveLength(1);
    expect(sent[0].allowedMentions).toEqual({
      parse: [],
      users: expect.arrayContaining([p1.discordId, p2.discordId]),
    });
    expect(bancho.said()).toEqual(
      expect.arrayContaining(['!mp set 0 3 2', '!mp invite oyuncu1', '!mp invite oyuncu2']),
    );
    expect(t.repos.rankedMatches.findById(GUILD_A, matchId)).toMatchObject({
      status: 'devam_ediyor',
      lobbyId: LOBBY_ID,
    });

    // Maçtayken yeniden kuyruğa girilemez.
    vi.advanceTimersByTime(5_000);
    expect(textOf(await run(p1, 'eslestir', { mod: '1v1' }))).toContain('Bitmemiş bir maçın var');

    bancho.lobby('oyuncu1 joined in slot 1.');
    bancho.lobby('oyuncu2 joined in slot 2.');
    // Tek havuz: oylama yok. Roll'u oyuncu2 kazandı: önce oyuncu1 banlar, sonra oyuncu2.
    expect(lobbies.view(matchId)).toMatchObject({ phase: 'ban', turn: 1, firstPickTeam: 2 });

    // Sırası olmayan oyuncu, izleyici ve banlı map sayılmaz.
    bancho.player('oyuncu2', 'NM1');
    bancho.player('yabanci', 'NM1');
    expect(lobbies.view(matchId).bans).toEqual([]);
    bancho.player('oyuncu1', 'nm1');
    bancho.player('oyuncu2', 'NM2');
    bancho.player('oyuncu2', 'NM1');
    expect(lobbies.view(matchId)).toMatchObject({ phase: 'pick', turn: 2 });
    expect(bancho.said().at(-1)).toContain('NM1 seçilemez');

    // Oyuncunun BanchoBot gibi yazdığı skor sayılmaz (yalnızca BanchoBot'tan okunur).
    bancho.player('oyuncu2', 'NM3');
    bancho.lobby('All players are ready');
    bancho.respond();
    bancho.player('oyuncu1', 'oyuncu1 finished playing (Score: 999999, PASSED).');
    bancho.lobby('oyuncu1 finished playing (Score: 100000, PASSED).');
    bancho.lobby('oyuncu2 finished playing (Score: 200000, PASSED).');
    bancho.lobby('The match has finished!');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(lobbies.view(matchId).score).toEqual({ 1: 0, 2: 1 });

    // Sırayla seçilir; seçen kazanamıyor: 1-1, 1-2, 2-2, 2-3, 3-3.
    const rest = [
      ['oyuncu1', 'NM4', 300_000, 100_000],
      ['oyuncu2', 'HD1', 100_000, 300_000],
      ['oyuncu1', 'HD2', 300_000, 100_000],
      ['oyuncu2', 'HR1', 100_000, 300_000],
      ['oyuncu1', 'DT1', 300_000, 100_000],
    ];
    for (const [picker, slot, s1, s2] of rest) {
      bancho.player(picker, slot);
      await playMap(s1, s2);
    }
    expect(bancho.said()).toContain('TB HYPE!');
    expect(lobbies.view(matchId)).toMatchObject({ currentSlot: 'TB', score: { 1: 3, 2: 3 } });

    await playMap(500_000, 400_000);

    // Sonuç, ELO ve geçmiş veritabanında.
    expect(t.repos.rankedMatches.findById(GUILD_A, matchId)).toMatchObject({
      status: 'tamamlandi',
      winnerTeam: 1,
      team1Score: 4,
      team2Score: 3,
      resultType: 'skor',
    });
    expect([elo(p1), elo(p2)]).toEqual([STARTING_ELO + 20, STARTING_ELO - 20]);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM rating_history').get().n).toBe(2);

    // Lobi kapatıldı, yer boşaldı, canlı mesaj güncellendi.
    expect(bancho.said().at(-1)).toBe('!mp close');
    bancho.respond();
    expect(lobbies.counts()).toEqual({ active: 0, waiting: 0 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(message.edit).toHaveBeenCalled();

    // Sonuç komutlarda görünür.
    expect(textOf(await run(p1, 'siralama'))).toContain(String(STARTING_ELO + 20));
    expect(textOf(await run(p1, 'gecmis'))).toContain('oyuncu2');
    expect(textOf(await run(p1, 'profil'))).toContain(String(STARTING_ELO + 20));

    // Beklenmeyen hata yok; IRC şifresi hiçbir günlüğe düşmedi.
    expect(logger.error).not.toHaveBeenCalled();
    expect(JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls])).not.toContain(
      'gizli-irc-sifresi',
    );

    // Maç bitti: yeniden kuyruğa girilebilir.
    expect(textOf(await run(p1, 'eslestir', { mod: '1v1' }))).toContain('Kuyruğa girdin');
  });

  it('bot maç ortasında yeniden başlarsa: maç iptal, ELO aynı, oyuncular yeniden girebilir', async () => {
    const matchId = await openLobby();
    lobbies.stop();

    const restarted = createRankedMatchService({ repos: t.repos });
    expect(restarted.cancelInterrupted().map((m) => m.id)).toEqual([matchId]);
    expect(t.repos.rankedMatches.findById(GUILD_A, matchId).status).toBe('iptal');
    expect([elo(p1), elo(p2)]).toEqual([STARTING_ELO, STARTING_ELO]);
    vi.advanceTimersByTime(5_000);
    expect(textOf(await run(p1, 'eslestir', { mod: '1v1' }))).toContain('Kuyruğa girdin');
  });

  it('komut spam’i: ikinci /eslestir çalışmaz, kaç saniye bekleneceği söylenir', async () => {
    await run(p1, 'eslestir', { mod: '1v1' });
    const reply = await run(p1, 'eslestir', { mod: '1v1' });
    expect(textOf(reply)).toContain('5 saniye sonra tekrar dene');
    expect(queue.counts(GUILD_A)['1v1']).toBe(1);
    expect(matchRow()).toEqual([]);
  });
});
