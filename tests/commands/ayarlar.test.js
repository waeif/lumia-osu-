import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, execute } from '../../src/commands/ayarlar.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';

const ADMIN = '100000000000000001';
const CHANNEL = '400000000000000001';
const MANAGE_GUILD = String(PermissionFlagsBits.ManageGuild);

let t, ctx, commands;
beforeEach(() => {
  t = createTestDb();
  ctx = { repos: t.repos };
  commands = new Map([['ayarlar', { data, execute }]]);
});
afterEach(() => t.close());

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

function fakeInteraction({ permissions = MANAGE_GUILD, botCanSend = true } = {}) {
  const interaction = {
    commandName: 'ayarlar',
    user: { id: ADMIN },
    guildId: GUILD_A,
    member: { permissions },
    client: { user: { id: '900000000000000001' } },
    deferred: false,
    replied: false,
    options: {
      getSubcommand: () => 'eslestirme-kanali',
      getChannel: () => ({ id: CHANNEL, permissionsFor: () => ({ has: () => botCanSend }) }),
    },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    editReply: vi.fn(),
    followUp: vi.fn(),
  };
  return interaction;
}

describe('/ayarlar eslestirme-kanali', () => {
  it('Discord tanımı: yalnızca sunucuda, varsayılan olarak Sunucuyu Yönet izni', () => {
    const json = data.toJSON();
    expect(json.contexts).toEqual([0]);
    expect(json.default_member_permissions).toBe(MANAGE_GUILD);
    expect(json.options[0]).toMatchObject({ name: 'eslestirme-kanali' });
    expect(json.options[0].options[0]).toMatchObject({ name: 'kanal', required: true });
  });

  it('yönetici kanalı ayarlar; denetim kaydı yazılır; yanıt gizli', async () => {
    const interaction = fakeInteraction();
    await handleCommand(interaction, commands, ctx, quietLogger());
    expect(t.repos.guildSettings.get(GUILD_A).matchmakingChannelId).toBe(CHANNEL);
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.embeds[0].data.color).toBe(COLORS.success);
    expect(payload.allowedMentions).toEqual({ parse: [] });
    const audit = t.db
      .prepare(
        "SELECT actor_discord_id AS actor FROM audit_log WHERE action = 'ayar_eslestirme_kanali'",
      )
      .all();
    expect(audit).toEqual([{ actor: ADMIN }]);
  });

  it('izni olmayan üye (komut gizlense bile) sunucu tarafında reddedilir', async () => {
    const interaction = fakeInteraction({ permissions: '0' });
    await handleCommand(interaction, commands, ctx, quietLogger());
    expect(t.repos.guildSettings.get(GUILD_A)).toBeUndefined();
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.embeds[0].data.description).toMatch(/Sunucuyu Yönet/);
  });

  it('botun yazamadığı kanal kaydedilmez, hangi iznin gerektiği söylenir', async () => {
    const interaction = fakeInteraction({ botCanSend: false });
    await handleCommand(interaction, commands, ctx, quietLogger());
    expect(t.repos.guildSettings.get(GUILD_A)).toBeUndefined();
    expect(interaction.reply.mock.calls[0][0].embeds[0].data.description).toMatch(/Mesaj Gönder/);
  });
});
