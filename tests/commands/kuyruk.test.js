import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, execute } from '../../src/commands/kuyruk.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { createQueueService } from '../../src/services/queueService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

let t, ctx, commands, p1, p2, clock;
beforeEach(() => {
  t = createTestDb();
  clock = 1_800_000_000_000;
  [p1, p2] = [1, 2].map((n) => linkedPlayer(t, n));
  ctx = {
    repos: t.repos,
    queue: createQueueService({ repos: t.repos, now: () => clock, logger: quietLogger() }),
  };
  commands = new Map([['kuyruk', { data, execute }]]);
});
afterEach(() => t.close());

function fakeInteraction(sub, { userId = p1.discordId, guildId = GUILD_A } = {}) {
  const interaction = {
    commandName: 'kuyruk',
    user: { id: userId },
    guildId,
    member: { permissions: '0' },
    deferred: false,
    replied: false,
    options: { getSubcommand: () => sub },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    editReply: vi.fn(),
    followUp: vi.fn(),
  };
  return interaction;
}

const run = async (sub, options) => {
  const interaction = fakeInteraction(sub, options);
  await handleCommand(interaction, commands, ctx, quietLogger());
  const payload = interaction.reply.mock.calls[0][0];
  expect(payload.flags).toBe(MessageFlags.Ephemeral);
  expect(payload.allowedMentions).toEqual({ parse: [] });
  return payload;
};

describe('/kuyruk', () => {
  it('Discord tanımı: durum ve ayril alt komutları', () => {
    expect(data.toJSON().options.map((o) => o.name)).toEqual(['durum', 'ayril']);
  });

  it('durum: kuyruktayken bekleme ve genişleyen aralık görünür, ❌ butonu var', async () => {
    ctx.queue.join({ guildId: GUILD_A, discordId: p1.discordId, mode: '1v1' });
    ctx.queue.join({ guildId: GUILD_A, discordId: p2.discordId, mode: '1v1' });
    clock += 31_000;
    const payload = await run('durum');
    const embed = payload.embeds[0].data;
    expect(embed.title).toBe('🔎 Kuyruktasın · ⚔️ 1v1');
    expect(embed.fields[1].value).toBe(`±125 (${STARTING_ELO - 125}–${STARTING_ELO + 125})`);
    expect(embed.fields[2].value).toBe('Sen + 1 kişi');
    expect(payload.components[0].components[0].data.custom_id).toBe('eslestir:cik');
  });

  it('durum: kuyrukta değilse yönlendirir ve sunucudaki kuyrukları gösterir', async () => {
    ctx.queue.join({ guildId: GUILD_A, discordId: p2.discordId, mode: '2v2' });
    const embed = (await run('durum')).embeds[0].data;
    expect(embed.title).toContain('Kuyrukta değilsin');
    expect(embed.description).toContain('/eslestir');
    expect(embed.fields.map((f) => f.value)).toEqual(['0 kişi', '1 kişi']);
  });

  it('durum: bitmemiş maçı takımlarıyla ve sonraki adımla gösterir', async () => {
    seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
    const embed = (await run('durum')).embeds[0].data;
    expect(embed.title).toBe('⚔️ Bitmemiş maçın var · ⚔️ 1v1');
    expect(embed.description).toContain(`oyuncu1 (${STARTING_ELO})`);
    expect(embed.description).toContain(`oyuncu2 (${STARTING_ELO})`);
    expect(embed.description).toContain('sonuç ve ELO Lumia tarafından otomatik yazılır');
  });

  it('durum: başka sunucunun kuyruğundaysa sunucu adı yazmadan söyler', async () => {
    ctx.queue.join({ guildId: GUILD_B, discordId: p1.discordId, mode: '1v1' });
    const embed = (await run('durum')).embeds[0].data;
    expect(embed.description).toContain('Başka bir sunucudaki kuyruktasın');
    expect(embed.description).not.toContain(GUILD_B);
  });

  it('ayril: kendini çıkarır; kuyrukta değilse ne yapacağını söyler', async () => {
    ctx.queue.join({ guildId: GUILD_A, discordId: p1.discordId, mode: '1v1' });
    const ok = (await run('ayril')).embeds[0].data;
    expect(ok.color).toBe(COLORS.success);
    expect(ctx.queue.status({ discordId: p1.discordId })).toBeNull();
    const again = (await run('ayril')).embeds[0].data;
    expect(again.color).toBe(COLORS.error);
    expect(again.description).toContain('/eslestir');
  });
});
