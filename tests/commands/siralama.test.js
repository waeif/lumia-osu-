import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buttons, data, execute } from '../../src/commands/siralama.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer } from '../helpers/fixtures.js';

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

let t, ctx, commands, players;
beforeEach(() => {
  t = createTestDb();
  ctx = { repos: t.repos };
  commands = new Map([['siralama', { data, execute, buttons }]]);
  players = Array.from({ length: 12 }, (_, i) => linkedPlayer(t, i + 1));
});
afterEach(() => t.close());

/** Oyuncuya doğrudan ELO kaydı (sıralama yalnızca okur). */
const setRating = (player, mode, elo, wins, losses, guildId = GUILD_A) =>
  t.db
    .prepare(
      `INSERT INTO player_ratings (guild_id, mode, player_id, elo, matches_played, wins, losses)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(guildId, mode, player.id, elo, wins + losses, wins, losses);

function fakeInteraction({
  userId = players[0].discordId,
  mode = null,
  page = null,
  customId,
} = {}) {
  const interaction = {
    commandName: 'siralama',
    customId,
    user: { id: userId },
    guildId: GUILD_A,
    member: { permissions: '0' },
    deferred: false,
    replied: false,
    message: { flags: { has: () => false } },
    options: { getString: () => mode, getInteger: () => page },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    update: vi.fn(),
    editReply: vi.fn(),
    followUp: vi.fn(),
  };
  return interaction;
}

const run = async (options) => {
  const interaction = fakeInteraction(options);
  await handleCommand(interaction, commands, ctx, quietLogger());
  return interaction.reply.mock.calls[0][0];
};

describe('/siralama', () => {
  it('Discord tanımı: isteğe bağlı mod ve sayfa', () => {
    const json = data.toJSON();
    expect(json.options.map((o) => [o.name, Boolean(o.required)])).toEqual([
      ['mod', false],
      ['sayfa', false],
    ]);
  });

  it('kanala gider: 🥇🥈🥉, hizalı tablo, kazanma oranı ve isteyenin sırası', async () => {
    setRating(players[0], '1v1', 1100, 3, 1);
    setRating(players[1], '1v1', 1050, 2, 2);
    setRating(players[2], '1v1', 990, 1, 3);
    setRating(players[3], '1v1', 950, 0, 2);
    setRating(players[4], '2v2', 1500, 9, 0);
    setRating(players[5], '1v1', 2000, 5, 0, GUILD_B);

    const payload = await run({ userId: players[1].discordId });
    expect(payload.flags).toBeUndefined();
    expect(payload.allowedMentions).toEqual({ parse: [] });
    const embed = payload.embeds[0].data;
    expect(embed.title).toBe('📈 ELO sıralaması · ⚔️ 1v1');
    const lines = embed.description.split('\n');
    expect(lines[1]).toMatch(/^#\s+Oyuncu\s+ELO\s+G-M\s+%$/);
    expect(lines[2]).toBe('🥇 oyuncu1          1100  3-1     75');
    expect(lines[3].startsWith('🥈 oyuncu2')).toBe(true);
    expect(lines[4].startsWith('🥉 oyuncu3')).toBe(true);
    expect(lines[5]).toBe('4  oyuncu4          950   0-2     0');
    expect(embed.description).not.toContain('oyuncu5'); // 2v2
    expect(embed.description).not.toContain('oyuncu6'); // başka sunucu
    expect(embed.description).toContain('Sen: **#2** · 1050 ELO');
    expect(payload.components).toEqual([]);
  });

  it('mod:2v2 yalnızca 2v2 ELO’larını gösterir; boşsa ne yapılacağını söyler', async () => {
    setRating(players[4], '2v2', 1500, 9, 0);
    expect((await run({ mode: '2v2' })).embeds[0].data.description).toContain('oyuncu5');
    t.db.prepare("DELETE FROM player_ratings WHERE mode = '2v2'").run();
    expect((await run({ mode: '2v2' })).embeds[0].data.description).toContain('/eslestir');
  });

  it('10’dan fazla oyuncuda sayfalanır; sayfa butonu basana gizli sayfa gönderir', async () => {
    players.forEach((p, i) => setRating(p, '1v1', 1200 - i * 10, 1, 0));
    const first = await run({});
    expect(first.embeds[0].data.description).toContain('Sayfa 1 / 2 · 12 oyuncu');
    const [prev, next] = first.components[0].components.map((c) => c.data);
    expect(prev.disabled).toBe(true);
    expect(next.custom_id).toBe('siralama:sayfa:1v1-2');

    const click = fakeInteraction({ customId: next.custom_id });
    await handleButton(click, commands, ctx, quietLogger());
    const page2 = click.reply.mock.calls[0][0];
    expect(page2.flags).toBe(MessageFlags.Ephemeral);
    expect(page2.embeds[0].data.description).toContain('11 oyuncu11');

    // Sınır dışı sayfa son sayfaya çekilir; bozuk buton ilk sayfayı açar.
    expect((await run({ page: 99 })).embeds[0].data.description).toContain('Sayfa 2 / 2');
    const broken = fakeInteraction({ customId: 'siralama:sayfa:3v3-1' });
    await handleButton(broken, commands, ctx, quietLogger());
    expect(broken.reply.mock.calls[0][0].embeds[0].data.description).toContain('Sayfa 1 / 2');
  });
});
