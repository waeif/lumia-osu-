import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  autocomplete,
  buttons,
  data,
  execute,
  ownMatchLine,
} from '../../src/commands/eslesmeler.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { bracketLine, LIMITS } from '../../src/lib/embeds.js';
import { createMatchResultService } from '../../src/services/matchResultService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { CREATOR, discordOf, startedTournament } from '../helpers/results.js';

let t, ctx, commands;
beforeEach(() => {
  t = createTestDb();
  ctx = { repos: t.repos, results: createMatchResultService({ repos: t.repos }) };
  commands = new Map([['eslesmeler', { data, execute, buttons, autocomplete }]]);
});
afterEach(() => t.close());

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

function fake({ userId = discordOf(1), values = {}, customId, guildId = GUILD_A } = {}) {
  const interaction = {
    commandName: 'eslesmeler',
    customId,
    user: { id: userId },
    guildId,
    member: { permissions: '0' },
    deferred: false,
    replied: false,
    options: { getInteger: (name) => values[name] ?? null },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    update: vi.fn(async () => {
      interaction.replied = true;
    }),
    followUp: vi.fn(async () => {}),
  };
  return interaction;
}

const run = async (opts) => {
  const i = fake(opts);
  await handleCommand(i, commands, ctx, quietLogger());
  return i.reply.mock.calls.at(-1)[0];
};

describe('/eslesmeler', () => {
  it('tek devam eden turnuvayı gösterir: gizli, tur başlıkları, hizalı kod bloğu, kendi maçı ▶', async () => {
    const s = startedTournament(t, GUILD_A, { players: 3 });
    const reply = await run({ userId: discordOf(2) });
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.allowedMentions).toEqual({ parse: [] });
    const embed = reply.embeds[0].data;
    expect(embed.color).toBe(COLORS.info);
    expect(embed.title).toBe('⚔️ Eşleşmeler · Kış Kupası');
    expect(embed.description).toContain('**Yarı Final**');
    expect(embed.description).toContain('**Final**');
    expect(embed.description).toContain('Şu an: **Yarı Final**');
    // 3 kişi: o1 bay geçer, o2–o3 oynar.
    expect(embed.description).toContain('  1  o1               →  BAY (tur atlar)');
    expect(embed.description).toContain('▶ 2  o2               vs     o3               Bekliyor');
    expect(embed.description).toContain('Sıradaki maçın: **Yarı Final · Maç 2** — rakibin **o3**');
    expect(embed.description).toContain('o1               vs     (bekleniyor)');
    const [prev, next] = reply.components[0].toJSON().components;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(true);
    expect(s.tournamentId).toBeGreaterThan(0);
  });

  it('kesinleşen maçta skor ve durum yazıyla görünür', async () => {
    const s = startedTournament(t, GUILD_A, { players: 4 });
    ctx.results.report({
      guildId: GUILD_A,
      actorId: CREATOR,
      matchId: s.matchAt(1, 1),
      score: '2-1',
    });
    const embed = (await run({ userId: '300000000000000099' })).embeds[0].data;
    expect(embed.description).toContain(' 1  o1               2-1    o4               Tamamlandı');
    expect(embed.description).not.toContain('Sıradaki maçın');
  });

  it('turnuva yoksa veya başka sunucudaysa ne yapılacağı söylenir', async () => {
    const s = startedTournament(t, GUILD_A);
    let reply = await run({ guildId: GUILD_B });
    expect(reply.embeds[0].data.description).toContain('devam eden bir turnuva yok');
    reply = await run({ guildId: GUILD_B, values: { turnuva: s.tournamentId } });
    expect(reply.embeds[0].data.description).toContain('bulunamadı');
    reply = await run({ values: { turnuva: s.tournamentId, tur: 5 } });
    expect(reply.embeds[0].data.description).toContain('2 turlu');
  });

  it('64 kişi: Discord sınırına sığmak için sayfalara bölünür, ▶️ ile gezilir', async () => {
    const s = startedTournament(t, GUILD_A, { players: 64 });
    // En kötü durum: osu! adları en uzun hâliyle (15 karakter).
    t.db.prepare("UPDATE players SET osu_username = printf('oyuncu_%08d', id)").run();
    // ve 1. tur bitmiş (satırlar en uzun: skor + "Tamamlandı"); 2. tura geçiş bu testte önemsiz.
    t.db
      .prepare(
        `UPDATE matches SET status = 'onaylandi', winner_id = player1_id,
                player1_score = 2, player2_score = 0 WHERE round = 1`,
      )
      .run();
    const first = await run({ userId: discordOf(64) });
    const embed = first.embeds[0].data;
    expect(embed.description.length).toBeLessThanOrEqual(LIMITS.description);
    expect(embed.description).toContain('Sayfa **1 / 2**');
    expect(embed.description).toContain('▶');
    const [, next] = first.components[0].toJSON().components;
    expect(next.disabled).toBe(false);

    const press = fake({ customId: next.custom_id });
    await handleButton(press, commands, ctx, quietLogger());
    const page2 = press.update.mock.calls[0][0].embeds[0].data;
    expect(page2.description).toContain('Sayfa **2 / 2**');
    expect(page2.description).toContain('**Final**');
    expect(page2.description.length).toBeLessThanOrEqual(LIMITS.description);

    // tur seçeneği ilgili sayfayı açar
    const last = await run({ values: { turnuva: s.tournamentId, tur: 6 } });
    expect(last.embeds[0].data.description).toContain('**Final**');
  });

  it('bozuk sayfa butonu gizli hata verir', async () => {
    const i = fake({ customId: 'eslesmeler:sayfa:abc' });
    await handleButton(i, commands, ctx, quietLogger());
    expect(i.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral);
  });
});

describe('yardımcılar', () => {
  it('oyuncu adı kod bloğunu bozamaz', () => {
    const line = bracketLine(
      {
        position: 1,
        status: 'bekliyor',
        player1Id: 1,
        player2Id: 2,
        player1Name: 'a```b',
        player2Name: 'c\nd',
      },
      null,
    );
    expect(line).not.toContain('```');
    expect(line).not.toContain('\n');
  });

  it('elenen oyuncunun sıradaki maçı yok', () => {
    expect(ownMatchLine([{ status: 'onaylandi', player1Id: 1, player2Id: 2 }], 1, 1)).toBeNull();
    expect(ownMatchLine([], 1, null)).toBeNull();
  });
});
