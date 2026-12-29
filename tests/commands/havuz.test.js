import { ButtonStyle, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autocomplete, buttons, data, execute } from '../../src/commands/havuz.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { createMapPoolService } from '../../src/services/mapPoolService.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';

const ADMIN = '100000000000000001';
const MANAGE_GUILD = String(PermissionFlagsBits.ManageGuild);
const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

let t, ctx, commands, osuApi;
beforeEach(() => {
  t = createTestDb();
  osuApi = {
    getBeatmaps: vi.fn(
      async (ids) =>
        new Map(
          ids.map((id) => [
            id,
            {
              beatmapId: id,
              mode: 'osu',
              artist: 'xi',
              title: `*Map* ${id}`,
              version: 'Insane',
              stars: 5.25,
            },
          ]),
        ),
    ),
  };
  ctx = { repos: t.repos, pools: createMapPoolService({ repos: t.repos, osuApi }) };
  commands = new Map([['havuz', { data, execute, buttons, autocomplete }]]);
});
afterEach(() => t.close());

function fakeInteraction({
  sub = 'ekle',
  values = {},
  permissions = MANAGE_GUILD,
  customId = null,
  guildId = GUILD_A,
  messageAge = 0,
} = {}) {
  const interaction = {
    commandName: 'havuz',
    customId,
    user: { id: ADMIN },
    guildId,
    member: { permissions },
    deferred: false,
    replied: false,
    message: { createdTimestamp: Date.now() - messageAge },
    options: {
      getSubcommand: () => sub,
      getString: (name) => values[name] ?? null,
      getInteger: (name) => values[name] ?? null,
      getFocused: () => values.focused ?? '',
    },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    deferReply: vi.fn(async () => {
      interaction.deferred = true;
    }),
    editReply: vi.fn(),
    update: vi.fn(async () => {
      interaction.replied = true;
    }),
    followUp: vi.fn(),
  };
  return interaction;
}

const run = async (options) => {
  const interaction = fakeInteraction(options);
  await handleCommand(interaction, commands, ctx, quietLogger());
  return interaction;
};
const addPool = (name = 'Başlangıç', elo = 1000, nm = '11 12 13') =>
  run({ values: { ad: name, elo, nm, hd: '14', tb: '15' } });

describe('/havuz — tanım ve yetki', () => {
  it('Discord tanımı: 4 alt komut, varsayılan Sunucuyu Yönet; ekle seçenekleri', () => {
    const json = data.toJSON();
    expect(json.default_member_permissions).toBe(MANAGE_GUILD);
    expect(json.options.map((o) => o.name)).toEqual(['ekle', 'liste', 'goster', 'sil']);
    expect(json.options[0].options.map((o) => [o.name, o.required ?? false])).toEqual([
      ['ad', true],
      ['elo', true],
      ['nm', true],
      ['hd', false],
      ['hr', false],
      ['dt', false],
      ['fm', false],
      ['tb', false],
    ]);
    expect(json.options[2].options[0].autocomplete).toBe(true);
  });

  it.each(['ekle', 'liste', 'goster', 'sil'])(
    '%s: izni olmayan reddedilir (sunucu tarafında)',
    async (sub) => {
      const interaction = await run({
        sub,
        permissions: '0',
        values: { ad: 'x', elo: 1000, nm: '1', havuz: '1' },
      });
      const payload = interaction.reply.mock.calls[0][0];
      expect(payload.flags).toBe(MessageFlags.Ephemeral);
      expect(payload.embeds[0].data.description ?? payload.embeds[0].data.title).toMatch(
        /Sunucuyu Yönet/,
      );
      expect(osuApi.getBeatmaps).not.toHaveBeenCalled();
      expect(t.repos.mapPools.page(GUILD_A).total).toBe(0);
    },
  );
});

describe('/havuz ekle', () => {
  it('defer → doğrulanır → gizli onay: slotlar, yıldız, map adı Markdown’dan arındırılmış', async () => {
    const interaction = await addPool();
    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    const embed = interaction.editReply.mock.calls[0][0].embeds[0].data;
    expect(embed.color).toBe(COLORS.success);
    expect(embed.title).toBe('✅ Havuz eklendi: Başlangıç');
    expect(embed.description).toContain('ELO **1000** · 5 map (NM 3 · HD 1 · TB 1)');
    expect(embed.fields.map((f) => f.name)).toEqual([
      'NM · NoMod',
      'HD · Hidden',
      'TB · Tiebreaker',
    ]);
    expect(embed.fields[0].value).toContain(
      '[NM1](https://osu.ppy.sh/b/11) xi - \\*Map\\* 11 [Insane] · ★5.25',
    );
  });

  it('hatalı seçenek adıyla söylenir', async () => {
    const interaction = await run({ values: { ad: 'X', elo: 1000, nm: '1', hr: 'abc' } });
    const embed = interaction.editReply.mock.calls[0][0].embeds[0].data;
    expect(embed.color).toBe(COLORS.error);
    expect(embed.description).toContain('`hr`');
  });
});

describe('/havuz liste, goster, otomatik tamamlama', () => {
  it('liste: ELO sırası, kod bloğu; boşsa sonraki adım', async () => {
    let interaction = await run({ sub: 'liste' });
    expect(interaction.reply.mock.calls[0][0].embeds[0].data.description).toContain('/havuz ekle');
    await addPool('Zor', 2000, '21');
    await addPool('Kolay', 800, '31');
    interaction = await run({ sub: 'liste' });
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    const description = payload.embeds[0].data.description;
    expect(description.indexOf('Kolay')).toBeLessThan(description.indexOf('Zor'));
    expect(payload.components).toEqual([]);
  });

  it('liste 10’dan fazlaysa ◀️ ▶️; sayfa butonu da yetki ister', async () => {
    for (let i = 0; i < 11; i++) {
      await t.repos.transactions.createPool(GUILD_A, {
        name: `H${i}`,
        elo: 1000 + i,
        createdBy: ADMIN,
        maps: [
          { slot: 'NM1', beatmapId: 100 + i, artist: 'a', title: 't', version: 'v', stars: 1 },
        ],
      });
    }
    const interaction = await run({ sub: 'liste' });
    const next = interaction.reply.mock.calls[0][0].components[0].components[1].data;
    expect(next.custom_id).toBe('havuz:sayfa:liste-2');
    const press = fakeInteraction({ customId: next.custom_id });
    await handleButton(press, commands, ctx, quietLogger());
    expect(press.update.mock.calls[0][0].embeds[0].data.description).toContain('Sayfa 2 / 2');
    const stranger = fakeInteraction({ customId: next.custom_id, permissions: '0' });
    await handleButton(stranger, commands, ctx, quietLogger());
    expect(stranger.update).not.toHaveBeenCalled();
  });

  it('goster: ID veya adla; başka sunucunun havuzu görünmez', async () => {
    await addPool();
    const pool = t.repos.mapPools.findByName(GUILD_A, 'Başlangıç');
    const shown = await run({ sub: 'goster', values: { havuz: String(pool.id) } });
    expect(shown.reply.mock.calls[0][0].embeds[0].data.title).toBe('🗂️ Havuz: Başlangıç');
    const other = await run({
      sub: 'goster',
      values: { havuz: String(pool.id) },
      guildId: GUILD_B,
    });
    expect(other.reply.mock.calls[0][0].embeds[0].data.color).toBe(COLORS.error);
  });

  it('otomatik tamamlama Türkçe harf duyarsız, değer havuz ID’si', async () => {
    await addPool('Kış Kupası', 1200, '41');
    const choices = autocomplete(fakeInteraction({ values: { focused: 'KIS' } }), ctx);
    expect(choices).toEqual([
      { name: 'Kış Kupası · ELO 1200', value: expect.stringMatching(/^\d+$/) },
    ]);
  });
});

describe('/havuz sil', () => {
  let pool, button;
  beforeEach(async () => {
    await addPool();
    pool = t.repos.mapPools.findByName(GUILD_A, 'Başlangıç');
    const interaction = await run({ sub: 'sil', values: { havuz: String(pool.id) } });
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.embeds[0].data.description).toContain('geri alınamaz');
    const [ok, cancel] = payload.components[0].components.map((c) => c.data);
    expect(ok).toMatchObject({ style: ButtonStyle.Danger, label: 'Sil' });
    expect(cancel).toMatchObject({ style: ButtonStyle.Secondary, label: 'Vazgeç' });
    button = ok.custom_id;
  });

  it('onay sonrası silinir', async () => {
    const press = fakeInteraction({ customId: button });
    await handleButton(press, commands, ctx, quietLogger());
    expect(press.update.mock.calls[0][0].embeds[0].data.color).toBe(COLORS.success);
    expect(t.repos.mapPools.findById(GUILD_A, pool.id)).toBeUndefined();
  });

  it('yetkisi olmayan butona basamaz; süresi dolmuş onay ve sahte anahtar reddedilir', async () => {
    const stranger = fakeInteraction({ customId: button, permissions: '0' });
    await handleButton(stranger, commands, ctx, quietLogger());
    expect(stranger.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral);

    const old = fakeInteraction({ customId: button, messageAge: 6 * 60_000 });
    await handleButton(old, commands, ctx, quietLogger());
    expect(old.update.mock.calls[0][0].embeds[0].data.description).toContain('süresi doldu');

    const forged = fakeInteraction({ customId: `havuz:sil-onayla:${pool.id}-abc` });
    await handleButton(forged, commands, ctx, quietLogger());
    expect(forged.update.mock.calls[0][0].embeds[0].data.description).toContain('artık yok');
    expect(t.repos.mapPools.findById(GUILD_A, pool.id)).toBeDefined();
  });

  it('vazgeç: havuz kalır', async () => {
    const press = fakeInteraction({ customId: button.replace('sil-onayla', 'sil-vazgec') });
    await handleButton(press, commands, ctx, quietLogger());
    expect(press.update.mock.calls[0][0].embeds[0].data.title).toContain('iptal edildi');
    expect(t.repos.mapPools.findById(GUILD_A, pool.id)).toBeDefined();
  });
});
