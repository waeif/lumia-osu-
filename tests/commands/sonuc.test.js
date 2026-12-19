import { ButtonStyle, MessageFlags, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autocomplete, buttons, data, execute, parseReportId } from '../../src/commands/sonuc.js';
import { handleAutocomplete } from '../../src/interactions/autocompleteHandler.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { UserError } from '../../src/lib/errors.js';
import { createMatchResultService } from '../../src/services/matchResultService.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';
import { CREATOR, discordOf, startedTournament } from '../helpers/results.js';

const ADMIN = '300000000000000002';
const CHANNEL = '600000000000000001';
const MESSAGE = '700000000000000001';

let t, s, ctx, commands, channelEdit;
beforeEach(() => {
  t = createTestDb();
  s = startedTournament(t, GUILD_A);
  t.repos.tournaments.setAnnouncement(GUILD_A, s.tournamentId, CHANNEL, MESSAGE);
  ctx = {
    repos: t.repos,
    results: createMatchResultService({ repos: t.repos, randomToken: () => 'tok1' }),
  };
  commands = new Map([['sonuc', { data, execute, buttons, autocomplete }]]);
  channelEdit = vi.fn(async () => {});
});
afterEach(() => t.close());

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

function fake({ userId, perms = [], subcommand = 'bildir', values = {}, customId, focused } = {}) {
  const interaction = {
    commandName: 'sonuc',
    customId,
    user: { id: userId },
    guildId: GUILD_A,
    member: { permissions: new PermissionsBitField(perms) },
    deferred: false,
    replied: false,
    message: { id: '700000000000000099', createdTimestamp: Date.now() },
    client: {
      channels: { fetch: vi.fn(async () => ({ messages: { edit: channelEdit } })) },
    },
    options: {
      getSubcommand: () => subcommand,
      getInteger: (name) => values[name] ?? null,
      getString: (name) => values[name] ?? null,
      getFocused: () => focused,
    },
    isButton: () => customId !== undefined,
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    update: vi.fn(async () => {
      interaction.replied = true;
    }),
    editReply: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
    respond: vi.fn(async () => {}),
  };
  return interaction;
}

const run = async (opts) => {
  const i = fake(opts);
  await handleCommand(i, commands, ctx, quietLogger());
  return i;
};
const press = async (customId, userId, perms) => {
  const i = fake({ customId, userId, perms });
  await handleButton(i, commands, ctx, quietLogger());
  return i;
};
const bildir = (userId, mac, skor, perms) => run({ userId, perms, values: { mac, skor } });
const lastReply = (i) => i.reply.mock.calls.at(-1)[0];
const lastUpdate = (i) => i.update.mock.calls.at(-1)[0];
const pendingReport = (matchId) => t.repos.matchReports.findPendingByMatch(GUILD_A, matchId);

describe('/sonuc tanımı', () => {
  it('yalnızca sunucuda; alt komutlar ve seçenekler açıklamalı', () => {
    const json = data.toJSON();
    expect(json.contexts).toEqual([0]);
    expect(json.options.map((o) => o.name)).toEqual(['bildir', 'duzelt']);
    for (const sub of json.options) {
      expect(sub.description).toBeTruthy();
      for (const option of sub.options) expect(option.description).toBeTruthy();
      expect(sub.options.find((o) => o.name === 'mac').autocomplete).toBe(true);
    }
  });

  it('bildirim kimliği doğrulanır', () => {
    expect(parseReportId('12')).toBe(12);
    expect(() => parseReportId('0')).toThrow(UserError);
    expect(() => parseReportId('1; DROP')).toThrow(UserError);
  });
});

describe('/sonuc bildir', () => {
  it('kanala herkese açık mesaj; rakibe Onayla/İtiraz et; yalnızca rakip bildirim alır', async () => {
    const m1 = s.matchAt(1, 1);
    const i = await bildir(discordOf(1), m1, '2-1');
    const reply = lastReply(i);
    expect(reply.flags).toBeUndefined();
    expect(reply.allowedMentions).toEqual({ parse: [], users: [discordOf(4)] });
    const embed = reply.embeds[0].data;
    expect(embed.title).toBe('⚔️ Sonuç bildirildi · Yarı Final · Maç 1');
    expect(embed.description).toContain('**o1** 2 – 1 **o4**');
    expect(embed.footer.text).toBe('Lumia • Kış Kupası');
    const [ok, dispute] = reply.components[0].toJSON().components;
    const reportId = pendingReport(m1).id;
    expect(ok).toMatchObject({ custom_id: `sonuc:onayla:${reportId}`, style: ButtonStyle.Success });
    expect(dispute).toMatchObject({
      custom_id: `sonuc:itiraz:${reportId}`,
      style: ButtonStyle.Danger,
    });
  });

  it('başkasının maçına bildirim: gizli hata, hiçbir şey kaydedilmez', async () => {
    const i = await bildir(discordOf(2), s.matchAt(1, 1), '2-0');
    const reply = lastReply(i);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.embeds[0].data.color).toBe(COLORS.error);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM match_reports').get().n).toBe(0);
  });

  it('geçersiz skor: hangi kuralın bozulduğu söylenir', async () => {
    const i = await bildir(discordOf(1), s.matchAt(1, 1), '5-0');
    expect(lastReply(i).embeds[0].data.description).toContain('BO3: kazanan skoru 2');
  });

  it('yönetici bildirirse doğrudan kesinleşir ve sıradaki maç söylenir', async () => {
    const i = await bildir(CREATOR, s.matchAt(1, 1), '2-0');
    const embed = lastReply(i).embeds[0].data;
    expect(embed.color).toBe(COLORS.success);
    expect(embed.title).toContain('Sonuç kaydedildi');
    expect(embed.description).toContain('Sıradaki maç: **Final · Maç 1** — rakibi bekleniyor');
  });

  it('ters bildirim: itiraz mesajı, yalnızca turnuvayı açan kişi bildirim alır', async () => {
    const m1 = s.matchAt(1, 1);
    await bildir(discordOf(1), m1, '2-0');
    const i = await bildir(discordOf(4), m1, '0-2');
    const reply = lastReply(i);
    expect(reply.allowedMentions).toEqual({ parse: [], users: [CREATOR] });
    expect(reply.embeds[0].data.color).toBe(COLORS.warning);
    expect(reply.embeds[0].data.description).toContain('farklı bir sonuç');
  });
});

describe('Onayla / İtiraz et butonları', () => {
  it('rakip onaylar: mesaj sonuçla değişir, butonlar kalkar, kazanan ilerler', async () => {
    const m1 = s.matchAt(1, 1);
    await bildir(discordOf(1), m1, '2-1');
    const i = await press(`sonuc:onayla:${pendingReport(m1).id}`, discordOf(4));
    const update = lastUpdate(i);
    expect(update.components).toEqual([]);
    expect(update.embeds[0].data.title).toBe('✅ Sonuç onaylandı · Yarı Final · Maç 1');
    expect(t.repos.matches.findById(GUILD_A, s.matchAt(2, 1)).player1Id).toBe(s.playerIds[0]);
  });

  it('bildiren kendi sonucunu onaylayamaz (gizli hata, mesaj değişmez)', async () => {
    const m1 = s.matchAt(1, 1);
    await bildir(discordOf(1), m1, '2-1');
    const i = await press(`sonuc:onayla:${pendingReport(m1).id}`, discordOf(1));
    expect(i.update).not.toHaveBeenCalled();
    expect(lastReply(i).flags).toBe(MessageFlags.Ephemeral);
    expect(t.repos.matches.findById(GUILD_A, m1).status).toBe('bildirildi');
  });

  it('itiraz: mesaj güncellenir, turnuvayı açan kişiye ayrıca haber verilir', async () => {
    const m1 = s.matchAt(1, 1);
    await bildir(discordOf(1), m1, '2-1');
    const reportId = pendingReport(m1).id;
    const i = await press(`sonuc:itiraz:${reportId}`, discordOf(4));
    expect(lastUpdate(i).components).toEqual([]);
    expect(lastUpdate(i).embeds[0].data.title).toContain('itiraz');
    const follow = i.followUp.mock.calls.at(-1)[0];
    expect(follow.content).toContain(`<@${CREATOR}>`);
    expect(follow.allowedMentions).toEqual({ parse: [], users: [CREATOR] });
    expect(t.repos.matches.findById(GUILD_A, m1).status).toBe('itiraz');
  });

  it('final onaylanınca şampiyon duyurusu (osu! pembesi, avatar) ve duyuru ⚪ Tamamlandı', async () => {
    await bildir(CREATOR, s.matchAt(1, 1), '2-0');
    await bildir(CREATOR, s.matchAt(1, 2), '2-0');
    const final = s.matchAt(2, 1);
    await bildir(discordOf(1), final, '2-1');
    const i = await press(`sonuc:onayla:${pendingReport(final).id}`, discordOf(2));

    const champion = i.followUp.mock.calls.at(-1)[0];
    expect(champion.allowedMentions).toEqual({ parse: [] });
    const embed = champion.embeds[0].data;
    expect(embed.color).toBe(COLORS.osu);
    expect(embed.title).toBe('🏆 Şampiyon: o1');
    expect(embed.thumbnail.url).toBe('https://a.ppy.sh/9001');
    expect(embed.fields.map((f) => f.value)).toContain('o2');
    expect(embed.fields.map((f) => f.value)).toContain('⚪ Tamamlandı');

    const [, edited] = channelEdit.mock.calls.at(-1);
    expect(edited.embeds[0].data.fields[0].value).toBe('⚪ Tamamlandı');
  });
});

describe('/sonuc duzelt', () => {
  const duzelt = (userId, mac, skor, sebep, perms) =>
    run({ userId, perms, subcommand: 'duzelt', values: { mac, skor, sebep } });

  it('yönetici: gizli onay sorusu; onayda kanala eski sonuç + sebeple duyuru', async () => {
    const m1 = s.matchAt(1, 1);
    await bildir(CREATOR, m1, '2-0');
    const ask = await duzelt(CREATOR, m1, '1-2', 'Skor ters girilmiş');
    const reply = lastReply(ask);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.embeds[0].data.color).toBe(COLORS.warning);
    const [ok, cancel] = reply.components[0].toJSON().components;
    expect(ok).toMatchObject({ custom_id: 'sonuc:duzelt-onayla:tok1', style: ButtonStyle.Success });
    expect(cancel.style).toBe(ButtonStyle.Secondary);
    expect(t.repos.matches.findById(GUILD_A, m1).winnerId).toBe(s.playerIds[0]);

    const i = await press('sonuc:duzelt-onayla:tok1', CREATOR);
    expect(lastUpdate(i).components).toEqual([]);
    const announce = i.followUp.mock.calls.at(-1)[0].embeds[0].data;
    expect(announce.title).toContain('Sonuç düzeltildi');
    expect(announce.description).toContain('Önceki sonuç: **o1** 2 – 0 **o4**');
    expect(announce.description).toContain('Skor ters girilmiş');
    expect(t.repos.matches.findById(GUILD_A, m1).winnerId).toBe(s.playerIds[3]);
  });

  it('oyuncu düzeltemez', async () => {
    const m1 = s.matchAt(1, 1);
    await bildir(CREATOR, m1, '2-0');
    const i = await duzelt(discordOf(4), m1, '0-2', 'bence yanlış');
    expect(lastReply(i).embeds[0].data.color).toBe(COLORS.error);
  });

  it('itirazlı finali düzeltmek turnuvayı bitirir ve şampiyonu duyurur', async () => {
    await bildir(CREATOR, s.matchAt(1, 1), '2-0');
    await bildir(CREATOR, s.matchAt(1, 2), '2-0');
    const final = s.matchAt(2, 1);
    await bildir(discordOf(1), final, '2-0');
    await press(`sonuc:itiraz:${pendingReport(final).id}`, discordOf(2));
    await duzelt(ADMIN, final, '0-2', 'Kayıt incelendi', [PermissionFlagsBits.ManageGuild]);
    const i = await press('sonuc:duzelt-onayla:tok1', ADMIN, [PermissionFlagsBits.ManageGuild]);
    expect(i.followUp.mock.calls.at(-1)[0].embeds[0].data.title).toBe('🏆 Şampiyon: o2');
    expect(t.repos.tournaments.findById(GUILD_A, s.tournamentId).status).toBe('tamamlandi');
  });

  it('vazgeç: hiçbir şey değişmez', async () => {
    const m1 = s.matchAt(1, 1);
    await bildir(CREATOR, m1, '2-0');
    await duzelt(CREATOR, m1, '0-2', 'x');
    await press('sonuc:duzelt-vazgec:tok1', CREATOR);
    const i = await press('sonuc:duzelt-onayla:tok1', CREATOR);
    expect(lastUpdate(i).embeds[0].data.color).toBe(COLORS.error);
    expect(t.repos.matches.findById(GUILD_A, m1).winnerId).toBe(s.playerIds[0]);
  });
});

describe('/sonuc otomatik tamamlama', () => {
  it('oyuncuya yalnızca kendi maçı önerilir', async () => {
    const i = fake({
      userId: discordOf(2),
      focused: { name: 'mac', value: '' },
    });
    await handleAutocomplete(i, commands, ctx, quietLogger());
    expect(i.respond.mock.calls[0][0]).toEqual([
      { name: 'Kış Kupası · Yarı Final · Maç 2 · o2 vs o3 (Bekliyor)', value: s.matchAt(1, 2) },
    ]);
  });
});
