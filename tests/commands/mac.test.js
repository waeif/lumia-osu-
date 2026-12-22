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

function fakeInteraction({ userId, skor = '3-1', customId = null, sub = 'sonuc' }) {
  const interaction = {
    commandName: 'mac',
    customId,
    user: { id: userId },
    guildId: GUILD_A,
    member: { permissions: '0' },
    deferred: false,
    replied: false,
    options: { getString: () => skor, getSubcommand: () => sub },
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

async function reportAs(player, skor = '3-1') {
  const interaction = fakeInteraction({ userId: player.discordId, skor });
  await handleCommand(interaction, commands, ctx, quietLogger());
  return interaction.reply.mock.calls[0][0];
}

describe('/mac sonuc', () => {
  it('Discord tanımı: sonuc alt komutu, zorunlu skor', () => {
    const sub = data.toJSON().options[0];
    expect(sub.name).toBe('sonuc');
    expect(sub.options[0]).toMatchObject({ name: 'skor', required: true });
  });

  it('bildirim kanala gider: yalnızca rakip etiketlenir, ✅ Onayla / ⚠️ İtiraz et', async () => {
    const payload = await reportAs(p1);
    expect(payload.flags).toBeUndefined();
    expect(payload.allowedMentions).toEqual({ parse: [], users: [p2.discordId] });
    expect(payload.embeds[0].data.title).toBe('📝 Sonuç bildirildi · ⚔️ 1v1');
    expect(payload.embeds[0].data.description).toContain('**oyuncu1** 3 – 1 **oyuncu2**');
    const [ok, dispute] = payload.components[0].components.map((c) => c.data);
    expect(ok).toMatchObject({ style: ButtonStyle.Success, label: 'Onayla' });
    expect(dispute).toMatchObject({ style: ButtonStyle.Danger, label: 'İtiraz et' });
    expect(ok.custom_id).toMatch(new RegExp(`^mac:onayla:${matchId}-`));
  });

  it('kabul kriteri: rakip onaylayınca kazanan +16, kaybeden −16 ve sonuç kanalda', async () => {
    const payload = await reportAs(p1, '1-3'); // p1 kaybetti
    const customId = payload.components[0].components[0].data.custom_id;
    const click = fakeInteraction({ userId: p2.discordId, customId });
    await handleButton(click, commands, ctx, quietLogger());
    const update = click.update.mock.calls[0][0];
    expect(update.components).toEqual([]);
    const embed = update.embeds[0].data;
    expect(embed.color).toBe(COLORS.success);
    expect(embed.fields[0]).toMatchObject({
      name: 'Kaybeden · 1. oyuncu',
      value: 'oyuncu1: 📈 −16 → 984',
    });
    expect(embed.fields[1]).toMatchObject({
      name: '🏅 Kazanan · 2. oyuncu',
      value: 'oyuncu2: 📈 +16 → 1016',
    });
    expect(t.repos.ratings.getOrDefault(GUILD_A, p2.id, '1v1').elo).toBe(1016);
  });

  it('bildiren kendi bildirimini onaylayamaz (gizli hata, ELO değişmez)', async () => {
    const payload = await reportAs(p1);
    const customId = payload.components[0].components[0].data.custom_id;
    const click = fakeInteraction({ userId: p1.discordId, customId });
    await handleButton(click, commands, ctx, quietLogger());
    expect(click.update).not.toHaveBeenCalled();
    expect(click.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral);
    expect(t.repos.ratings.getOrDefault(GUILD_A, p1.id, '1v1').elo).toBe(1000);
  });

  it('itiraz: bildirim sıfırlanır, oyuncular yeniden bildirebilir', async () => {
    const payload = await reportAs(p1);
    const customId = payload.components[0].components[1].data.custom_id;
    const click = fakeInteraction({ userId: p2.discordId, customId });
    await handleButton(click, commands, ctx, quietLogger());
    const update = click.update.mock.calls[0][0];
    expect(update.embeds[0].data.title).toBe('⚠️ Sonuca itiraz edildi · ⚔️ 1v1');
    expect(update.allowedMentions).toEqual({ parse: [], users: [p1.discordId, p2.discordId] });
    expect((await reportAs(p1, '2-0')).embeds[0].data.title).toContain('Sonuç bildirildi');
  });

  it('hatalı skor: hangi parametrenin yanlış olduğu söylenir', async () => {
    const payload = await reportAs(p1, 'üç-bir');
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.embeds[0].data.description).toContain('`skor`');
  });
});

describe('/mac iptal', () => {
  it('Discord tanımı: iptal alt komutu', () => {
    expect(data.toJSON().options.map((o) => o.name)).toEqual(['sonuc', 'iptal']);
  });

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
  it('sonuç kesinleşince veya maç iptal edilince açık lobi kapatılır', async () => {
    ctx.lobbies = { matchEnded: vi.fn() };
    const payload = await reportAs(p1, '3-1');
    const press = fakeInteraction({
      userId: p2.discordId,
      customId: payload.components[0].components[0].data.custom_id,
    });
    await handleButton(press, commands, ctx, quietLogger());
    expect(ctx.lobbies.matchEnded).toHaveBeenCalledWith(GUILD_A, matchId);
  });
});
