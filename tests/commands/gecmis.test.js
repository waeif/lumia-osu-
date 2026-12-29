import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buttons, data, execute } from '../../src/commands/gecmis.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { createRankedMatchService } from '../../src/services/rankedMatchService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

let t, ctx, commands, p1, p2, p3, clock;
beforeEach(() => {
  t = createTestDb();
  clock = Date.parse('2026-12-21T12:00:00.000Z');
  [p1, p2, p3] = [1, 2, 3].map((n) => linkedPlayer(t, n));
  ctx = { repos: t.repos, ranked: createRankedMatchService({ repos: t.repos, now: () => clock }) };
  commands = new Map([['gecmis', { data, execute, buttons }]]);
});
afterEach(() => t.close());

const play = (guildId, a, b, s1, s2) => {
  const matchId = seedRankedMatch(t, guildId, '1v1', [[a.id], [b.id]]);
  ctx.ranked.complete({ guildId, matchId, team1Score: s1, team2Score: s2, actorId: 'x' });
  clock += 60_000;
  return matchId;
};

function fakeInteraction({ userId = p1.discordId, targetId = null, customId } = {}) {
  const interaction = {
    commandName: 'gecmis',
    customId,
    user: { id: userId },
    guildId: GUILD_A,
    member: { permissions: '0' },
    deferred: false,
    replied: false,
    options: { getUser: () => (targetId ? { id: targetId } : null) },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    update: vi.fn(),
    editReply: vi.fn(),
    followUp: vi.fn(),
  };
  return interaction;
}

describe('/gecmis', () => {
  it('gizli yanıt: en yeni maç önce, skor, rakip, mod ve puan değişimi', async () => {
    const first = play(GUILD_A, p1, p2, 3, 1);
    const second = play(GUILD_A, p3, p1, 2, 0);
    play(GUILD_B, p1, p3, 2, 0);

    const interaction = fakeInteraction();
    await handleCommand(interaction, commands, ctx, quietLogger());
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    const lines = payload.embeds[0].data.description.split('\n');
    expect(lines[0]).toContain(`**#${second}** ⚔️ 1v1 · ❌ Mağlubiyet **0–2** vs oyuncu3 · 📈 −`);
    expect(lines[1]).toContain(
      `**#${first}** ⚔️ 1v1 · ✅ Galibiyet **3–1** vs oyuncu2 · 📈 +20 → ${STARTING_ELO + 20}`,
    );
    expect(payload.embeds[0].data.description).toContain('2 maç'); // başka sunucu sayılmaz
  });

  it('başka bir üyenin geçmişi; hesap bağlı değilse yönlendirir', async () => {
    play(GUILD_A, p1, p2, 3, 1);
    const other = fakeInteraction({ targetId: p2.discordId });
    await handleCommand(other, commands, ctx, quietLogger());
    expect(other.reply.mock.calls[0][0].embeds[0].data.title).toBe('🕑 Maç geçmişi · oyuncu2');

    const missing = fakeInteraction({ targetId: '299999999999999999' });
    await handleCommand(missing, commands, ctx, quietLogger());
    expect(missing.reply.mock.calls[0][0].embeds[0].data.description).toContain('/hesap bagla');
  });

  it('maç yoksa ne yapılacağını söyler; 10’dan fazla maçta sayfa butonları', async () => {
    const empty = fakeInteraction();
    await handleCommand(empty, commands, ctx, quietLogger());
    expect(empty.reply.mock.calls[0][0].embeds[0].data.description).toContain('/eslestir');

    for (let i = 0; i < 11; i++) play(GUILD_A, p1, i % 2 ? p2 : p3, 2, 1);
    const full = fakeInteraction();
    await handleCommand(full, commands, ctx, quietLogger());
    const next = full.reply.mock.calls[0][0].components[0].components[1].data;
    expect(next.custom_id).toBe(`gecmis:sayfa:${p1.id}-2`);

    const click = fakeInteraction({ customId: next.custom_id });
    await handleButton(click, commands, ctx, quietLogger());
    expect(click.update.mock.calls[0][0].embeds[0].data.description).toContain('Sayfa 2 / 2');
  });
});
