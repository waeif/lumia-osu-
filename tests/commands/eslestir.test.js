import { ButtonStyle, MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buttons, data, execute, LEAVE_BUTTON_ID } from '../../src/commands/eslestir.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { UserError } from '../../src/lib/errors.js';
import { createQueueService } from '../../src/services/queueService.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';
import { linkedPlayer } from '../helpers/fixtures.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

let t, ctx, commands, player, clock;
beforeEach(() => {
  t = createTestDb();
  clock = 1_800_000_000_000;
  player = linkedPlayer(t, 1);
  const queue = createQueueService({ repos: t.repos, now: () => clock, logger: quietLogger() });
  // Lobi yöneticisi hazır (osu! bağlı, havuz var); engelli durumlar ayrı testte.
  ctx = { repos: t.repos, queue, lobbies: { readiness: () => null } };
  commands = new Map([['eslestir', { data, execute, buttons }]]);
});
afterEach(() => t.close());

function fakeInteraction({ userId = player.discordId, mode = '1v1' } = {}) {
  const interaction = {
    commandName: 'eslestir',
    customId: LEAVE_BUTTON_ID,
    user: { id: userId },
    guildId: GUILD_A,
    channelId: '300000000000000001',
    member: { permissions: '0' },
    deferred: false,
    replied: false,
    options: { getString: () => mode },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    update: vi.fn(async () => {
      interaction.replied = true;
    }),
    editReply: vi.fn(),
    followUp: vi.fn(),
  };
  return interaction;
}

describe('/eslestir', () => {
  it('Discord tanımı: zorunlu mod seçeneği, 1v1 ve 2v2', () => {
    const json = data.toJSON();
    expect(json.contexts).toEqual([0]);
    expect(json.options[0]).toMatchObject({ name: 'mod', required: true });
    expect(json.options[0].choices.map((c) => c.value)).toEqual(['1v1', '2v2']);
    expect(json.options[0].choices[0].name).toBe('⚔️ 1v1');
  });

  it('kuyruğa girer: gizli yanıt, mod rozeti, ELO, aralık, bekleyen sayısı ve ❌ butonu', async () => {
    const interaction = fakeInteraction({ mode: '2v2' });
    await handleCommand(interaction, commands, ctx, quietLogger());
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.allowedMentions).toEqual({ parse: [] });
    const embed = payload.embeds[0].data;
    expect(embed.color).toBe(COLORS.info);
    expect(embed.title).toBe('🔎 Kuyruğa girdin · 👥 2v2');
    expect(embed.fields.map((f) => [f.name, f.value])).toEqual([
      ["📈 ELO'n", String(STARTING_ELO)],
      ['🎯 Şu anki aralık', `±100 (${STARTING_ELO - 100}–${STARTING_ELO + 100})`],
      ['⏳ Bekleyen', 'Yalnızca sen'],
    ]);
    expect(embed.description).toContain(`<t:${Math.floor(clock / 1000)}:R>`);
    const button = payload.components[0].components[0].data;
    expect(button).toMatchObject({
      custom_id: 'eslestir:cik',
      style: ButtonStyle.Danger,
      label: 'Kuyruktan çık',
    });
    expect(ctx.queue.counts(GUILD_A)['2v2']).toBe(1);
  });

  it('hesabı bağlı değilse kuyruğa almaz ve /hesap bagla’ya yönlendirir', async () => {
    const interaction = fakeInteraction({ userId: '299999999999999999' });
    await handleCommand(interaction, commands, ctx, quietLogger());
    const embed = interaction.reply.mock.calls[0][0].embeds[0].data;
    expect(embed.color).toBe(COLORS.error);
    expect(embed.description).toContain('/hesap bagla');
    expect(ctx.queue.counts(GUILD_A)['1v1']).toBe(0);
  });

  it('zaten kuyruktaysa ne yapacağı söylenir', async () => {
    await handleCommand(fakeInteraction(), commands, ctx, quietLogger());
    const second = fakeInteraction({ mode: '2v2' });
    await handleCommand(second, commands, ctx, quietLogger());
    expect(second.reply.mock.calls[0][0].embeds[0].data.description).toContain('/kuyruk ayril');
  });
});

describe('/eslestir: maç oynanamayacaksa kuyruğa alınmaz (Faz 9)', () => {
  it('osu! IRC yapılandırılmamış (lobi yöneticisi yok)', async () => {
    ctx.lobbies = null;
    const interaction = fakeInteraction();
    await handleCommand(interaction, commands, ctx, quietLogger());
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.embeds[0].data.description).toContain('osu!’ya bağlı değil');
    expect(ctx.queue.status({ discordId: player.discordId })).toBeNull();
  });

  it('lobi yöneticisinin engeli (bağlantı koptu, havuz yok) aynen gösterilir', async () => {
    ctx.lobbies = { readiness: () => new UserError('Bu sunucuda henüz map havuzu yok.', 'Ekle.') };
    const interaction = fakeInteraction();
    await handleCommand(interaction, commands, ctx, quietLogger());
    expect(interaction.reply.mock.calls[0][0].embeds[0].data.description).toContain(
      'map havuzu yok',
    );
    expect(ctx.queue.status({ discordId: player.discordId })).toBeNull();
  });
});

describe('❌ Kuyruktan çık butonu', () => {
  it('basan kişiyi kuyruktan çıkarır, butonu kaldırır', async () => {
    await handleCommand(fakeInteraction(), commands, ctx, quietLogger());
    const click = fakeInteraction();
    await handleButton(click, commands, ctx, quietLogger());
    const payload = click.update.mock.calls[0][0];
    expect(payload.components).toEqual([]);
    expect(payload.embeds[0].data.title).toBe('✅ Kuyruktan çıktın · ⚔️ 1v1');
    expect(ctx.queue.status({ discordId: player.discordId })).toBeNull();
  });

  it('kuyrukta değilken (ör. bot yeniden başladı) bilgilendirir', async () => {
    const click = fakeInteraction();
    await handleButton(click, commands, ctx, quietLogger());
    const payload = click.update.mock.calls[0][0];
    expect(payload.embeds[0].data.title).toContain('Zaten kuyrukta değilsin');
    expect(payload.components).toEqual([]);
  });

  it('başkasının butonuna bassa bile yalnızca kendi kaydı etkilenir', async () => {
    const other = linkedPlayer(t, 2);
    await handleCommand(fakeInteraction(), commands, ctx, quietLogger());
    await handleButton(fakeInteraction({ userId: other.discordId }), commands, ctx, quietLogger());
    expect(ctx.queue.status({ discordId: player.discordId })).not.toBeNull();
  });
});
