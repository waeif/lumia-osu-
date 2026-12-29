import { ButtonStyle, MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buttons, data, execute } from '../../src/commands/mac.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { createRankedMatchService } from '../../src/services/rankedMatchService.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

let t, ctx, commands, p1, p2, matchId;
beforeEach(() => {
  t = createTestDb();
  [p1, p2] = [1, 2].map((n) => linkedPlayer(t, n));
  // Kabul kriteri koşulu: iki oyuncu da 10+ maç oynamış, eşit puanlı.
  for (const p of [p1, p2]) {
    t.db
      .prepare(
        `INSERT INTO player_ratings (guild_id, mode, player_id, elo, matches_played, wins, losses)
         VALUES (?, '1v1', ?, 1000, 10, 5, 5)`,
      )
      .run(GUILD_A, p.id);
  }
  matchId = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
  ctx = { repos: t.repos, ranked: createRankedMatchService({ repos: t.repos }) };
  commands = new Map([['mac', { data, execute, buttons }]]);
});
afterEach(() => t.close());

function fakeInteraction({ userId, customId = null, sub = 'iptal' }) {
  const interaction = {
    commandName: 'mac',
    customId,
    user: { id: userId },
    guildId: GUILD_A,
    member: { permissions: '0' },
    deferred: false,
    replied: false,
    options: { getSubcommand: () => sub },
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

describe('/mac sonuc kaldırıldı (Faz 9)', () => {
  it('Discord tanımında yalnızca iptal var', () => {
    expect(data.toJSON().options.map((o) => o.name)).toEqual(['iptal']);
  });

  it('eski bildirim mesajındaki ✅ Onayla butonu artık sonuç yazmaz', async () => {
    const click = fakeInteraction({ userId: p2.discordId, customId: 'mac:onayla:1-abc' });
    await handleButton(click, commands, ctx, quietLogger());
    expect(click.update).not.toHaveBeenCalled();
    expect(click.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral);
    expect(t.repos.rankedMatches.findById(GUILD_A, matchId).status).not.toBe('tamamlandi');
  });
});

describe('/mac iptal', () => {
  it('istek kanala: yalnızca rakip etiketlenir, 🗑️ İptali onayla; rakip basınca iptal', async () => {
    const request = fakeInteraction({ userId: p1.discordId, sub: 'iptal' });
    await handleCommand(request, commands, ctx, quietLogger());
    const payload = request.reply.mock.calls[0][0];
    expect(payload.flags).toBeUndefined();
    expect(payload.allowedMentions).toEqual({ parse: [], users: [p2.discordId] });
    expect(payload.embeds[0].data.title).toBe('🗑️ İptal istendi · ⚔️ 1v1');
    expect(payload.embeds[0].data.description).toContain('ELO değişmez');
    const button = payload.components[0].components[0].data;
    expect(button).toMatchObject({ style: ButtonStyle.Danger, label: 'İptali onayla' });

    // İsteyen kendi isteğini onaylayamaz (gizli hata)
    const self = fakeInteraction({ userId: p1.discordId, customId: button.custom_id });
    await handleButton(self, commands, ctx, quietLogger());
    expect(self.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral);

    const press = fakeInteraction({ userId: p2.discordId, customId: button.custom_id });
    await handleButton(press, commands, ctx, quietLogger());
    const update = press.update.mock.calls[0][0];
    expect(update.components).toEqual([]);
    expect(update.embeds[0].data.color).toBe(COLORS.error);
    expect(update.embeds[0].data.description).toContain('ELO değişmedi');
    expect(t.repos.rankedMatches.findById(GUILD_A, matchId).status).toBe('iptal');
  });

  it('rakip de /mac iptal yazarsa maç hemen iptal edilir ve iki oyuncu etiketlenir', async () => {
    await handleCommand(
      fakeInteraction({ userId: p1.discordId, sub: 'iptal' }),
      commands,
      ctx,
      quietLogger(),
    );
    const second = fakeInteraction({ userId: p2.discordId, sub: 'iptal' });
    await handleCommand(second, commands, ctx, quietLogger());
    const payload = second.reply.mock.calls[0][0];
    expect(payload.allowedMentions.users.sort()).toEqual([p1.discordId, p2.discordId].sort());
    expect(payload.embeds[0].data.title).toContain('İptal');
    expect(payload.components).toBeUndefined();
  });
});

describe('/mac ve osu! lobisi', () => {
  it('maç iptal edilince açık lobi kapatılır', async () => {
    ctx.lobbies = { matchEnded: vi.fn() };
    for (const p of [p1, p2]) {
      await handleCommand(
        fakeInteraction({ userId: p.discordId, sub: 'iptal' }),
        commands,
        ctx,
        quietLogger(),
      );
    }
    expect(ctx.lobbies.matchEnded).toHaveBeenCalledWith(GUILD_A, matchId);
  });
});
