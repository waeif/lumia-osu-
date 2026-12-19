import { MessageFlags, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, execute } from '../../src/commands/ayarlar.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { createSettingsService } from '../../src/services/settingsService.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';

const ADMIN = '300000000000000001';
const ROLE_1 = '500000000000000001';
const ROLE_2 = '500000000000000002';

let t, ctx, commands;
beforeEach(() => {
  t = createTestDb();
  ctx = { repos: t.repos, settings: createSettingsService({ repos: t.repos }) };
  commands = new Map([['ayarlar', { data, execute }]]);
});
afterEach(() => t.close());

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

function fakeInteraction({
  perms = [PermissionFlagsBits.ManageGuild],
  role = { id: ROLE_1, managed: false },
  guildId = GUILD_A,
  member,
} = {}) {
  const interaction = {
    commandName: 'ayarlar',
    user: { id: ADMIN },
    guildId,
    member:
      member === undefined
        ? { permissions: new PermissionsBitField(perms), roles: { cache: new Map() } }
        : member,
    deferred: false,
    replied: false,
    options: {
      getSubcommand: () => 'organizator-rolu',
      getRole: () => role,
    },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    editReply: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
  };
  return interaction;
}

const lastReply = (interaction) => interaction.reply.mock.calls.at(-1)[0];
const run = (interaction) => handleCommand(interaction, commands, ctx, quietLogger());

describe('/ayarlar tanımı', () => {
  it('yalnızca sunucuda ve varsayılan olarak ManageGuild iznine görünür', () => {
    const json = data.toJSON();
    expect(json.name).toBe('ayarlar');
    expect(json.contexts).toEqual([0]); // InteractionContextType.Guild
    expect(json.default_member_permissions).toBe(PermissionFlagsBits.ManageGuild.toString());
    const sub = json.options.find((o) => o.name === 'organizator-rolu');
    expect(sub.description).toBeTruthy();
    expect(sub.options[0]).toMatchObject({ name: 'rol', required: true });
  });
});

describe('/ayarlar organizator-rolu', () => {
  it('yönetici rolü ayarlar: ephemeral başarı, bahsetme kapalı, kayıt yazılır', async () => {
    const interaction = fakeInteraction();
    await run(interaction);

    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.allowedMentions).toEqual({ parse: [] });
    expect(reply.embeds[0].data.color).toBe(COLORS.success);
    expect(reply.embeds[0].data.description).toContain(`<@&${ROLE_1}>`);
    expect(t.repos.guildSettings.get(GUILD_A).organizerRoleId).toBe(ROLE_1);
  });

  it('rol değişince önceki rol de belirtilir', async () => {
    await run(fakeInteraction());
    const interaction = fakeInteraction({ role: { id: ROLE_2, managed: false } });
    await run(interaction);
    expect(lastReply(interaction).embeds[0].data.description).toContain(`<@&${ROLE_1}>`);
    expect(t.repos.guildSettings.get(GUILD_A).organizerRoleId).toBe(ROLE_2);
  });

  it('ManageGuild izni olmayan kullanıcı reddedilir, hiçbir şey yazılmaz', async () => {
    // Discord'da komut gizli olsa bile (ör. izinler Entegrasyonlar'dan açıldıysa) sunucu reddeder.
    const interaction = fakeInteraction({ perms: [PermissionFlagsBits.SendMessages] });
    await run(interaction);

    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.embeds[0].data.color).toBe(COLORS.error);
    expect(reply.embeds[0].data.description).toContain('Sunucuyu Yönet');
    expect(t.repos.guildSettings.get(GUILD_A)).toBeUndefined();
  });

  it('organizatör rolündeki kişi rolü değiştiremez', async () => {
    await run(fakeInteraction());
    const organizer = {
      permissions: new PermissionsBitField([]),
      roles: { cache: new Map([[ROLE_1, { id: ROLE_1 }]]) },
    };
    const interaction = fakeInteraction({ member: organizer, role: { id: ROLE_2 } });
    await run(interaction);

    expect(lastReply(interaction).embeds[0].data.color).toBe(COLORS.error);
    expect(t.repos.guildSettings.get(GUILD_A).organizerRoleId).toBe(ROLE_1);
  });

  it('@everyone seçilirse ne yapılacağını söyleyen hata', async () => {
    const interaction = fakeInteraction({ role: { id: GUILD_A, managed: false } });
    await run(interaction);

    const description = lastReply(interaction).embeds[0].data.description;
    expect(description).toContain('@everyone');
    expect(description).toContain('→');
    expect(t.repos.guildSettings.get(GUILD_A)).toBeUndefined();
  });

  it('bot rolü seçilirse reddedilir', async () => {
    const interaction = fakeInteraction({ role: { id: ROLE_1, managed: true } });
    await run(interaction);
    expect(lastReply(interaction).embeds[0].data.color).toBe(COLORS.error);
  });

  it('sunucu dışında (üye yok) reddedilir', async () => {
    const interaction = fakeInteraction({ guildId: null, member: null });
    await run(interaction);
    expect(lastReply(interaction).embeds[0].data.color).toBe(COLORS.error);
  });
});
