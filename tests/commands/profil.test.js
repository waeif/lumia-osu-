import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, execute } from '../../src/commands/profil.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { PROFILE_CACHE_TTL_MS } from '../../src/services/osuApi.js';
import { createProfileService } from '../../src/services/profileService.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';
import { linkedPlayer } from '../helpers/fixtures.js';

let t, osuApi, ctx, commands, player, clock;
beforeEach(() => {
  t = createTestDb();
  player = linkedPlayer(t, 1);
  clock = Date.parse(player.osuSyncedAt);
  osuApi = {
    getUser: vi.fn(async () => ({
      osuUserId: player.osuUserId,
      username: 'oyuncu1',
      countryCode: 'TR',
      rank: 900,
      pp: 5000,
      avatarUrl: null,
    })),
  };
  ctx = {
    repos: t.repos,
    osuApi,
    profiles: createProfileService({
      repos: t.repos,
      osuApi,
      now: () => clock,
      logger: { warn: vi.fn() },
    }),
  };
  commands = new Map([['profil', { data, execute }]]);
});
afterEach(() => t.close());

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

function fakeInteraction({ userId = player.discordId, targetId = null } = {}) {
  const interaction = {
    commandName: 'profil',
    user: { id: userId },
    guildId: GUILD_A,
    deferred: false,
    replied: false,
    options: { getUser: () => (targetId ? { id: targetId } : null) },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    deferReply: vi.fn(async () => {
      interaction.deferred = true;
    }),
    editReply: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
  };
  return interaction;
}

describe('/profil', () => {
  it('yalnızca sunucuda kullanılabilir, Türkçe açıklamalı isteğe bağlı kullanici seçeneği', () => {
    const json = data.toJSON();
    expect(json.contexts).toEqual([0]);
    expect(json.options[0]).toMatchObject({ name: 'kullanici', type: 6 });
    expect(json.options[0].required).toBeFalsy();
  });

  it('önbellek tazeyse defer etmeden kanala (herkese açık) profil gönderir', async () => {
    const interaction = fakeInteraction();
    await handleCommand(interaction, commands, ctx, quietLogger());

    expect(interaction.deferReply).not.toHaveBeenCalled();
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBeUndefined();
    expect(payload.allowedMentions).toEqual({ parse: [] });
    expect(payload.embeds[0].data.color).toBe(COLORS.osu);
    expect(osuApi.getUser).not.toHaveBeenCalled();
  });

  it('önbellek eskiyse herkese açık defer edip editReply ile gönderir', async () => {
    clock += PROFILE_CACHE_TTL_MS;
    const interaction = fakeInteraction();
    await handleCommand(interaction, commands, ctx, quietLogger());

    expect(interaction.deferReply).toHaveBeenCalledWith();
    expect(interaction.editReply.mock.calls[0][0].embeds[0].data.fields[0].value).toBe('#900');
  });

  it('başka bir üyenin profilini gösterir', async () => {
    const other = linkedPlayer(t, 2);
    const interaction = fakeInteraction({ targetId: other.discordId });
    await handleCommand(interaction, commands, ctx, quietLogger());
    expect(interaction.reply.mock.calls[0][0].embeds[0].data.title).toContain('oyuncu2');
  });

  it('hesap bağlı değilse hata yalnızca kullanıcıya görünür', async () => {
    const interaction = fakeInteraction({ targetId: '399999999999999999' });
    await handleCommand(interaction, commands, ctx, quietLogger());

    expect(interaction.deferReply).not.toHaveBeenCalled();
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.embeds[0].data.description).toContain('henüz osu! hesabını bağlamamış');
  });
});
