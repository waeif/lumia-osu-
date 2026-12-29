import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMatchAnnouncement,
  createCancelAnnouncer,
  createMatchAnnouncer,
} from '../../src/lib/matchAnnouncer.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';

const CHANNEL = '400000000000000001';
const SETTINGS_CHANNEL = '400000000000000002';

let t, players, sent, client, logger;
beforeEach(() => {
  t = createTestDb();
  players = [1, 2, 3, 4].map((n) => linkedPlayer(t, n));
  sent = [];
  client = {
    channels: {
      fetch: vi.fn(async (id) => ({
        id,
        guildId: GUILD_A,
        send: vi.fn(async (payload) => {
          sent.push({ channelId: id, payload });
          return { id: '500000000000000001' };
        }),
      })),
    },
  };
  logger = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };
});
afterEach(() => t.close());

const event = (matchId, queued) => ({
  guildId: GUILD_A,
  matchId,
  mode: '1v1',
  players: queued.map((p, i) => ({ ...p, playerId: p.id, joinedAt: i, channelId: CHANNEL })),
});

describe('buildMatchAnnouncement', () => {
  it('1v1: yalnızca eşleşen iki kişi etiketlenir; ELO ve mod rozeti görünür', () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[players[0].id], [players[1].id]]);
    const payload = buildMatchAnnouncement(t.repos.rankedMatches.findById(GUILD_A, id));
    expect(payload.allowedMentions).toEqual({
      parse: [],
      users: [players[0].discordId, players[1].discordId],
    });
    expect(payload.content).toBe(`<@${players[0].discordId}> <@${players[1].discordId}>`);
    const embed = payload.embeds[0].data;
    expect(embed.title).toBe('⚔️ Eşleşme bulundu · ⚔️ 1v1');
    expect(embed.fields.map((f) => f.name)).toEqual(['1. oyuncu', '2. oyuncu']);
    expect(embed.fields[0].value).toContain(`oyuncu1 · 📈 ${STARTING_ELO}`);
    expect(embed.description).toContain('Lumia’dan davet gelecek');
  });

  it('2v2: takım ortalamaları ve dört kişi', () => {
    const id = seedRankedMatch(t, GUILD_A, '2v2', [
      [players[0].id, players[3].id],
      [players[1].id, players[2].id],
    ]);
    const payload = buildMatchAnnouncement(t.repos.rankedMatches.findById(GUILD_A, id));
    expect(payload.allowedMentions.users).toHaveLength(4);
    const embed = payload.embeds[0].data;
    expect(embed.title).toBe('⚔️ Eşleşme bulundu · 👥 2v2');
    expect(embed.fields.map((f) => f.name)).toEqual([
      `1. takım (ort. ${STARTING_ELO})`,
      `2. takım (ort. ${STARTING_ELO})`,
    ]);
  });
});

describe('createMatchAnnouncer', () => {
  it('ayar yoksa son kuyruğa girenin kanalına gönderir ve duyuruyu kaydeder', async () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[players[0].id], [players[1].id]]);
    await createMatchAnnouncer({ client, repos: t.repos, logger })(
      event(id, [players[0], players[1]]),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].channelId).toBe(CHANNEL);
    expect(t.repos.rankedMatches.findById(GUILD_A, id)).toMatchObject({
      announcementChannelId: CHANNEL,
      announcementMessageId: '500000000000000001',
    });
  });

  it('eşleşme kanalı ayarlıysa oraya gönderir', async () => {
    t.repos.guildSettings.setMatchmakingChannel(GUILD_A, SETTINGS_CHANNEL, '100000000000000001');
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[players[0].id], [players[1].id]]);
    await createMatchAnnouncer({ client, repos: t.repos, logger })(
      event(id, [players[0], players[1]]),
    );
    expect(sent[0].channelId).toBe(SETTINGS_CHANNEL);
  });

  it('başka sunucunun kanalına yazmaz; gönderim hatası fırlatılmaz, günlüğe yazılır', async () => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[players[0].id], [players[1].id]]);
    client.channels.fetch.mockResolvedValueOnce({ guildId: GUILD_B, send: vi.fn() });
    const announce = createMatchAnnouncer({ client, repos: t.repos, logger });
    await announce(event(id, [players[0], players[1]]));
    expect(sent).toEqual([]);
    client.channels.fetch.mockRejectedValueOnce(new Error('Missing Access'));
    await expect(announce(event(id, [players[0], players[1]]))).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe('createCancelAnnouncer (24 saat zaman aşımı)', () => {
  const cancelled = (guildId = GUILD_A) => {
    const id = seedRankedMatch(t, GUILD_A, '1v1', [[players[0].id], [players[1].id]]);
    t.repos.rankedMatches.setAnnouncement(GUILD_A, id, CHANNEL, '500000000000000009');
    t.repos.transactions.cancelRankedMatch(GUILD_A, {
      matchId: id,
      reason: '24 saat içinde sonuçlanmadı.',
      actorId: 'lumia',
    });
    return { ...t.repos.rankedMatches.findById(GUILD_A, id), guildId };
  };

  it('duyuru kanalına sebep ve "ELO değişmedi"; yalnızca oyuncular etiketlenir', async () => {
    await createCancelAnnouncer({ client, logger })(cancelled());
    expect(sent).toHaveLength(1);
    const { payload } = sent[0];
    expect(payload.allowedMentions).toEqual({
      parse: [],
      users: [players[0].discordId, players[1].discordId],
    });
    expect(payload.embeds[0].data.description).toContain('24 saat içinde sonuçlanmadı.');
    expect(payload.embeds[0].data.description).toContain('ELO değişmedi');
  });

  it('kanal başka sunucudaysa yazılmaz; gönderim hatası botu çökertmez', async () => {
    await createCancelAnnouncer({ client, logger })(cancelled(GUILD_B));
    expect(sent).toHaveLength(0);
    client.channels.fetch = vi.fn(async () => {
      throw new Error('Missing Access');
    });
    await expect(createCancelAnnouncer({ client, logger })(cancelled())).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
  });
});
