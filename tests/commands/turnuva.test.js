import { ButtonStyle, MessageFlags, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCreateModal,
  buttons,
  CREATE_FIELDS,
  CREATE_MODAL_ID,
  data,
  autocomplete,
  execute,
  modals,
  parsePageButtonId,
  parseTournamentId,
} from '../../src/commands/turnuva.js';
import { buildAnnouncement } from '../../src/lib/announcements.js';
import { handleAutocomplete } from '../../src/interactions/autocompleteHandler.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { handleModal } from '../../src/interactions/modalHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { createTournamentService } from '../../src/services/tournamentService.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';

/** Turnuvayı açan kişi (osu! hesabı bağlı). Organizatör rolü yoktur. */
const ORGANIZER = '300000000000000001';
const ADMIN_ID = '300000000000000002';
const OTHER = '300000000000000077';
const SECOND = '300000000000000078';
const CHANNEL = '600000000000000001';
const MESSAGE = '700000000000000001';

let t, ctx, commands, osuApi;
beforeEach(() => {
  t = createTestDb();
  link(ORGANIZER, 777001);
  osuApi = { getUser: vi.fn() };
  ctx = { repos: t.repos, tournaments: createTournamentService({ repos: t.repos, osuApi }) };
  commands = new Map([['turnuva', { data, execute, modals, buttons, autocomplete }]]);
});
afterEach(() => t.close());

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

/** Discord kullanıcısına bağlı bir osu! hesabı ekler. */
function link(discordId, osuUserId) {
  const p = t.repos.players.getOrCreate(discordId);
  t.repos.players.linkOsuAccount(p.id, {
    osuUserId,
    username: `osu${osuUserId}`,
    countryCode: 'TR',
    rank: 5000,
    pp: 5000,
    avatarUrl: null,
  });
}

/** Üye + kullanıcı kimliği (fakeInteraction `userId`'yi interaction.user.id yapar). */
const member = ({ perms = [], userId = ORGANIZER } = {}) => ({
  userId,
  permissions: new PermissionsBitField(perms),
  roles: { cache: new Map() },
});
/** Turnuvayı açan kişi: yönetici izni yok. */
const organizer = () => member();
/** Başka bir oyuncu: turnuvayı açan kişi değil, yönetici değil. */
const player = () => member({ userId: OTHER });
const admin = () => member({ userId: ADMIN_ID, perms: [PermissionFlagsBits.ManageGuild] });

const FORM = Object.freeze({
  [CREATE_FIELDS.name]: 'Kış Kupası',
  [CREATE_FIELDS.description]: '@everyone gelsin',
  [CREATE_FIELDS.maxParticipants]: '16',
  [CREATE_FIELDS.bestOf]: 'BO5',
  [CREATE_FIELDS.rankRange]: '1000-50000',
});

function fakeInteraction({ memberValue = organizer(), fields = FORM, customId } = {}) {
  const interaction = {
    commandName: 'turnuva',
    customId,
    user: { id: memberValue?.userId ?? ORGANIZER },
    guildId: GUILD_A,
    member: memberValue,
    deferred: false,
    replied: false,
    options: { getSubcommand: () => 'olustur' },
    fields: { getTextInputValue: (id) => fields[id] ?? '' },
    showModal: vi.fn(async () => {}),
    reply: vi.fn(async (options) => {
      interaction.replied = true;
      return options?.withResponse
        ? { resource: { message: { id: MESSAGE, channelId: CHANNEL } } }
        : undefined;
    }),
    editReply: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
  };
  return interaction;
}

const runCommand = (interaction) => handleCommand(interaction, commands, ctx, quietLogger());
const submit = (opts) => {
  const interaction = fakeInteraction({ customId: CREATE_MODAL_ID, ...opts });
  return handleModal(interaction, commands, ctx, quietLogger()).then(() => interaction);
};
const lastReply = (interaction) => interaction.reply.mock.calls.at(-1)[0];
const lastFollowUp = (interaction) => interaction.followUp.mock.calls.at(-1)[0];
const tournamentCount = () => t.db.prepare('SELECT COUNT(*) AS n FROM tournaments').get().n;

describe('/turnuva tanımı', () => {
  it('yalnızca sunucuda; olustur alt komutu açıklamalı', () => {
    const json = data.toJSON();
    expect(json.contexts).toEqual([0]);
    expect(json.options.find((o) => o.name === 'olustur').description).toBeTruthy();
  });

  it('modal 5 alanlı, sınırlar ve örnek metinler dolu', () => {
    const json = buildCreateModal().toJSON();
    expect(json.custom_id).toBe(CREATE_MODAL_ID);
    expect(json.components).toHaveLength(5);
    const inputs = Object.fromEntries(json.components.map((c) => [c.component.custom_id, c]));
    expect(Object.keys(inputs).sort()).toEqual(Object.values(CREATE_FIELDS).sort());
    expect(inputs[CREATE_FIELDS.name].component).toMatchObject({ required: true, max_length: 64 });
    expect(inputs[CREATE_FIELDS.description].component).toMatchObject({
      required: false,
      max_length: 500,
    });
    for (const label of json.components) {
      expect(label.label).toBeTruthy();
      expect(label.component.placeholder).toBeTruthy();
    }
  });
});

describe('/turnuva olustur — komut', () => {
  it('osu! hesabı bağlı herkese formu açar (organizatör rolü yok)', async () => {
    const interaction = fakeInteraction();
    await runCommand(interaction);
    expect(interaction.showModal).toHaveBeenCalledOnce();
    expect(interaction.reply).not.toHaveBeenCalled();
  });

  it('hesabı bağlı olmayana form açılmaz; ne yapacağı söylenir', async () => {
    const interaction = fakeInteraction({ memberValue: player() });
    await runCommand(interaction);
    expect(interaction.showModal).not.toHaveBeenCalled();
    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.embeds[0].data.color).toBe(COLORS.error);
    expect(reply.embeds[0].data.description).toContain('/hesap bagla');
  });

  it('sunucu yöneticisi de hesap bağlamadan turnuva açamaz', async () => {
    const interaction = fakeInteraction({ memberValue: admin() });
    await runCommand(interaction);
    expect(interaction.showModal).not.toHaveBeenCalled();
  });

  it('bitmemiş turnuvası olan kişiye form açılmaz (kişi başı 1)', async () => {
    await submit();
    const interaction = fakeInteraction();
    await runCommand(interaction);
    expect(interaction.showModal).not.toHaveBeenCalled();
    expect(lastReply(interaction).embeds[0].data.description).toContain('bitmemiş');
  });
});

describe('/turnuva olustur — form gönderimi', () => {
  it('duyuruyu kanala gönderir: herkese açık, mor embed, rozet, butonlar, bahsetme kapalı', async () => {
    const interaction = await submit();

    const announcement = lastReply(interaction);
    expect(announcement.flags).toBeUndefined(); // ephemeral DEĞİL: herkes görür
    expect(announcement.withResponse).toBe(true);
    expect(announcement.allowedMentions).toEqual({ parse: [] });
    const embed = announcement.embeds[0].data;
    expect(embed.color).toBe(COLORS.info);
    expect(embed.title).toBe('🏆 Kış Kupası');
    expect(embed.footer.text).toBe('Lumia • Kış Kupası');
    expect(embed.fields.map((f) => f.value)).toEqual([
      '🟢 Kayıt açık',
      '0 / 16',
      'BO5',
      '#1.000 – #50.000',
    ]);
    const [join, leave] = announcement.components[0].toJSON().components;
    expect(join).toMatchObject({ label: 'Katıl', style: ButtonStyle.Primary, disabled: false });
    expect(leave).toMatchObject({ label: 'Ayrıl', style: ButtonStyle.Secondary, disabled: false });

    const row = t.db
      .prepare(
        'SELECT id, guild_id, name, status, created_by, announcement_channel_id, announcement_message_id FROM tournaments',
      )
      .get();
    expect(row).toEqual({
      id: row.id,
      guild_id: GUILD_A,
      name: 'Kış Kupası',
      status: 'kayit_acik',
      created_by: ORGANIZER,
      announcement_channel_id: CHANNEL,
      announcement_message_id: MESSAGE,
    });
    expect(join.custom_id).toBe(`turnuva:katil:${row.id}`);
    expect(leave.custom_id).toBe(`turnuva:ayril:${row.id}`);
  });

  it('turnuvayı açana yalnızca kendisinin göreceği onay gider', async () => {
    const interaction = await submit();
    const confirmation = lastFollowUp(interaction);
    expect(confirmation.flags).toBe(MessageFlags.Ephemeral);
    expect(confirmation.embeds[0].data.color).toBe(COLORS.success);
    expect(confirmation.allowedMentions).toEqual({ parse: [] });
  });

  it('@everyone içeren açıklama kimseyi etiketlemez', async () => {
    const interaction = await submit();
    expect(lastReply(interaction).allowedMentions).toEqual({ parse: [] });
    expect(lastReply(interaction).embeds[0].data.description).toContain('@everyone gelsin');
  });

  it('hesap gönderimde yeniden kontrol edilir (form açıkken hesap kaldırılmış olabilir)', async () => {
    const interaction = await submit({ memberValue: player() });
    expect(lastReply(interaction).embeds[0].data.color).toBe(COLORS.error);
    expect(tournamentCount()).toBe(0);
  });

  it('hatalı alanı söyleyen hata; duyuru gönderilmez, hiçbir şey yazılmaz', async () => {
    const interaction = await submit({
      fields: { ...FORM, [CREATE_FIELDS.maxParticipants]: '100' },
    });
    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.embeds[0].data.description).toContain('Kontenjan');
    expect(reply.embeds[0].data.description).toContain('→');
    expect(tournamentCount()).toBe(0);
  });

  it('form iki kez gönderilirse ikinci turnuva açılmaz (kişi başı sınır)', async () => {
    await submit();
    const interaction = await submit({ fields: { ...FORM, [CREATE_FIELDS.name]: 'Başka' } });
    expect(lastReply(interaction).embeds[0].data.description).toContain('bitmemiş');
    expect(tournamentCount()).toBe(1);
  });

  it('aynı adla ikinci turnuva reddedilir (başka kişi açsa bile)', async () => {
    link(SECOND, 777002);
    await submit();
    const interaction = await submit({ memberValue: member({ userId: SECOND }) });
    expect(lastReply(interaction).embeds[0].data.description).toContain('aynı adla');
    expect(tournamentCount()).toBe(1);
  });

  it('Markdown içeren ad duyuru başlığında kaçışlanır', async () => {
    const interaction = await submit({ fields: { ...FORM, [CREATE_FIELDS.name]: '**Kalın**' } });
    expect(lastReply(interaction).embeds[0].data.title).toBe('🏆 \\*\\*Kalın\\*\\*');
  });
});

describe('buildAnnouncement (butonların durumu)', () => {
  const tournament = (overrides = {}) => ({
    id: 7,
    guildId: GUILD_A,
    name: 'Kupa',
    description: null,
    status: 'kayit_acik',
    maxParticipants: 4,
    bestOf: 1,
    rankMin: null,
    rankMax: null,
    createdBy: ORGANIZER,
    ...overrides,
  });
  const buttonsOf = (message) => message.components[0].toJSON().components;

  it('kayıt açık ve yer varken iki buton da etkin', () => {
    const [join, leave] = buttonsOf(buildAnnouncement(tournament(), 3));
    expect(join.disabled).toBe(false);
    expect(leave.disabled).toBe(false);
  });

  it('kontenjan dolunca Katıl devre dışı ve yazıyla "Kontenjan dolu"; Ayrıl etkin', () => {
    const message = buildAnnouncement(tournament(), 4);
    const [join, leave] = buttonsOf(message);
    expect(join).toMatchObject({ disabled: true, label: 'Kontenjan dolu' });
    expect(leave.disabled).toBe(false);
    expect(message.embeds[0].data.fields[1].value).toBe('4 / 4 · dolu');
  });

  it.each(['kayit_kapali', 'devam_ediyor', 'tamamlandi', 'iptal'])(
    '%s durumunda iki buton da gizlenmez, devre dışı gösterilir',
    (status) => {
      const [join, leave] = buttonsOf(buildAnnouncement(tournament({ status }), 2));
      expect(join).toMatchObject({ disabled: true, label: 'Katıl' });
      expect(leave.disabled).toBe(true);
    },
  );
});

describe('/turnuva katil ve ⚔️ Katıl butonu', () => {
  const PLAYER = '300000000000000050';
  let tournamentId, announcement, channel;

  beforeEach(async () => {
    await submit(); // duyurusu CHANNEL/MESSAGE olan turnuva
    tournamentId = t.db.prepare('SELECT id FROM tournaments').get().id;
    const player = t.repos.players.getOrCreate(PLAYER);
    t.repos.players.linkOsuAccount(player.id, {
      osuUserId: 4242,
      username: 'oyuncu',
      countryCode: 'TR',
      rank: 2000, // turnuvanın aralığı 1000-50000
      pp: 4000,
      avatarUrl: null,
    });
    announcement = { id: MESSAGE, edit: vi.fn(async () => {}) };
    channel = { messages: { edit: vi.fn(async () => {}) } };
  });

  function joinInteraction({ customId, viaButton = false, userId = PLAYER } = {}) {
    const interaction = fakeInteraction({ memberValue: player(), customId });
    interaction.user = { id: userId };
    interaction.options = {
      getSubcommand: () => 'katil',
      getInteger: () => tournamentId,
    };
    interaction.deferReply = vi.fn(async () => {
      interaction.deferred = true;
    });
    interaction.client = { channels: { fetch: vi.fn(async () => channel) } };
    if (viaButton) interaction.message = announcement;
    return interaction;
  }
  const lastEdit = (interaction) => interaction.editReply.mock.calls.at(-1)[0];

  it('komut: düşünüyor göstergesi gizli, başarı mesajı, duyuru kanaldan bulunup güncellenir', async () => {
    const interaction = joinInteraction();
    await runCommand(interaction);

    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    const reply = lastEdit(interaction);
    expect(reply.embeds[0].data.color).toBe(COLORS.success);
    expect(reply.embeds[0].data.description).toContain('1 / 16');
    expect(reply.allowedMentions).toEqual({ parse: [] });
    expect(t.repos.participants.count(GUILD_A, tournamentId)).toBe(1);

    expect(interaction.client.channels.fetch).toHaveBeenCalledWith(CHANNEL);
    const [messageId, payload] = channel.messages.edit.mock.calls[0];
    expect(messageId).toBe(MESSAGE);
    expect(payload.embeds[0].data.fields[1].value).toBe('1 / 16');
    expect(payload.allowedMentions).toEqual({ parse: [] });
  });

  it('buton: katılan kişi basan kişidir; üzerindeki duyuru doğrudan güncellenir', async () => {
    const interaction = joinInteraction({
      customId: `turnuva:katil:${tournamentId}`,
      viaButton: true,
    });
    await handleButton(interaction, commands, ctx, quietLogger());

    expect(lastEdit(interaction).embeds[0].data.color).toBe(COLORS.success);
    expect(announcement.edit).toHaveBeenCalledOnce();
    expect(interaction.client.channels.fetch).not.toHaveBeenCalled();
    const player = t.repos.players.findByDiscordId(PLAYER);
    expect(t.repos.participants.isParticipant(GUILD_A, tournamentId, player.id)).toBe(true);
  });

  it('kontenjan dolunca güncellenen duyuruda Katıl devre dışı', async () => {
    t.db.prepare('UPDATE tournaments SET max_participants = 2').run();
    const other = t.repos.players.getOrCreate('300000000000000051');
    t.repos.participants.add(GUILD_A, tournamentId, other.id, 10);
    const interaction = joinInteraction({
      customId: `turnuva:katil:${tournamentId}`,
      viaButton: true,
    });
    await handleButton(interaction, commands, ctx, quietLogger());

    const payload = announcement.edit.mock.calls[0][0];
    expect(payload.components[0].toJSON().components[0]).toMatchObject({
      disabled: true,
      label: 'Kontenjan dolu',
    });
  });

  it('hesabı bağlı olmayana ne yapacağını söyler, kayıt ve duyuru değişmez', async () => {
    const interaction = joinInteraction({ userId: '300000000000000099' });
    await runCommand(interaction);

    const description = lastEdit(interaction).embeds[0].data.description;
    expect(description).toContain('/hesap bagla');
    expect(t.repos.participants.count(GUILD_A, tournamentId)).toBe(0);
    expect(channel.messages.edit).not.toHaveBeenCalled();
  });

  it('ikinci basışta "zaten kayıtlısın" der, tek kayıt kalır', async () => {
    await runCommand(joinInteraction());
    const second = joinInteraction();
    await runCommand(second);
    expect(lastEdit(second).embeds[0].data.description).toContain('zaten kayıtlısın');
    expect(t.repos.participants.count(GUILD_A, tournamentId)).toBe(1);
  });

  it('duyuru güncellenemezse katılım yine geçerli', async () => {
    channel.messages.edit.mockRejectedValueOnce(new Error('Unknown Message'));
    const interaction = joinInteraction();
    await runCommand(interaction);
    expect(lastEdit(interaction).embeds[0].data.color).toBe(COLORS.success);
    expect(t.repos.participants.count(GUILD_A, tournamentId)).toBe(1);
  });

  it('bozuk buton kimliği reddedilir', () => {
    for (const bad of [null, '', '0', '-1', 'abc', '1e3', '9'.repeat(16)]) {
      expect(() => parseTournamentId(bad)).toThrow(/geçersiz/);
    }
    expect(parseTournamentId('42')).toBe(42);
  });

  it('🚪 Ayrıl butonu: tek tıkla ayrılır, gizli onay, duyuru güncellenir', async () => {
    await runCommand(joinInteraction());
    const interaction = joinInteraction({
      customId: `turnuva:ayril:${tournamentId}`,
      viaButton: true,
    });
    await handleButton(interaction, commands, ctx, quietLogger());

    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.allowedMentions).toEqual({ parse: [] });
    expect(reply.embeds[0].data.color).toBe(COLORS.success);
    expect(reply.embeds[0].data.description).toContain('0 / 16');
    expect(t.repos.participants.count(GUILD_A, tournamentId)).toBe(0);
    const payload = announcement.edit.mock.calls.at(-1)[0];
    expect(payload.embeds[0].data.fields[1].value).toBe('0 / 16');
  });

  it('/turnuva ayril: kayıt kapandıysa ne yapacağını söyler, kayıt kalır', async () => {
    await runCommand(joinInteraction());
    t.repos.tournaments.transitionStatus(GUILD_A, tournamentId, 'kayit_acik', 'kayit_kapali');
    const interaction = joinInteraction();
    interaction.options.getSubcommand = () => 'ayril';
    await runCommand(interaction);

    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.embeds[0].data.description).toContain('organizatör');
    expect(t.repos.participants.count(GUILD_A, tournamentId)).toBe(1);
  });

  it('kayıtlı olmayan Ayrıl’a basarsa bilgilendirilir, duyuru değişmez', async () => {
    const interaction = joinInteraction({
      customId: `turnuva:ayril:${tournamentId}`,
      viaButton: true,
    });
    await handleButton(interaction, commands, ctx, quietLogger());
    expect(lastReply(interaction).embeds[0].data.description).toContain('kayıtlı değilsin');
    expect(announcement.edit).not.toHaveBeenCalled();
  });
});

describe('/turnuva katilimcilar', () => {
  let tournamentId;
  beforeEach(() => {
    tournamentId = t.repos.tournaments.create(GUILD_A, {
      name: 'Liste Kupası',
      maxParticipants: 32,
      createdBy: ORGANIZER,
    });
    for (let i = 0; i < 12; i++) {
      const p = t.repos.players.getOrCreate(`3000000000000002${String(i).padStart(2, '0')}`);
      t.repos.players.linkOsuAccount(p.id, {
        osuUserId: 9000 + i,
        username: `oyuncu${i}`,
        countryCode: 'TR',
        rank: 100 + i,
        pp: 1,
        avatarUrl: null,
      });
      t.repos.participants.add(GUILD_A, tournamentId, p.id, 100 + i);
    }
  });

  function listInteraction({ page = null, customId, guildId = GUILD_A } = {}) {
    const interaction = fakeInteraction({ memberValue: player(), customId });
    interaction.guildId = guildId;
    interaction.options = {
      getSubcommand: () => 'katilimcilar',
      getInteger: (name) => (name === 'turnuva' ? tournamentId : page),
    };
    interaction.update = vi.fn(async () => {
      interaction.replied = true;
    });
    interaction.isButton = () => Boolean(customId);
    return interaction;
  }
  const buttonsOf = (payload) => payload.components[0].toJSON().components;

  it('herkes kullanabilir; gizli yanıt, 1. sayfa, ◀️ devre dışı ▶️ etkin', async () => {
    const interaction = listInteraction();
    await runCommand(interaction);

    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.allowedMentions).toEqual({ parse: [] });
    expect(reply.embeds[0].data.description).toContain('Sayfa **1 / 2**');
    const [prev, next] = buttonsOf(reply);
    expect(prev).toMatchObject({ disabled: true, style: ButtonStyle.Secondary, label: 'Önceki' });
    expect(next).toMatchObject({
      disabled: false,
      style: ButtonStyle.Secondary,
      custom_id: `turnuva:sayfa:${tournamentId}-2`,
    });
  });

  it('▶️ aynı mesajı 2. sayfayla günceller; son sayfada ▶️ devre dışı', async () => {
    const interaction = listInteraction({ customId: `turnuva:sayfa:${tournamentId}-2` });
    await handleButton(interaction, commands, ctx, quietLogger());

    expect(interaction.reply).not.toHaveBeenCalled();
    const payload = interaction.update.mock.calls[0][0];
    expect(payload.embeds[0].data.description).toContain('Sayfa **2 / 2**');
    const [prev, next] = buttonsOf(payload);
    expect(prev).toMatchObject({ disabled: false, custom_id: `turnuva:sayfa:${tournamentId}-1` });
    expect(next.disabled).toBe(true);
  });

  it('sayfa seçeneği fazla büyükse son sayfa gösterilir', async () => {
    const interaction = listInteraction({ page: 50 });
    await runCommand(interaction);
    expect(lastReply(interaction).embeds[0].data.description).toContain('Sayfa **2 / 2**');
  });

  it('başka sunucudan bakılamaz', async () => {
    const interaction = listInteraction({ guildId: '222222222222222222' });
    await runCommand(interaction);
    expect(lastReply(interaction).embeds[0].data.color).toBe(COLORS.error);
  });

  it('bozuk sayfa butonu kimliği reddedilir', () => {
    for (const bad of [null, '', '1', '0-1', 'a-1', '1-100', '1-1-1']) {
      expect(() => parsePageButtonId(bad)).toThrow(/geçersiz/);
    }
    expect(parsePageButtonId('12-0')).toEqual({ tournamentId: 12, page: 0 });
  });

  it('tanım: turnuva zorunlu ve önerili, sayfa isteğe bağlı ≥1', () => {
    const sub = data.toJSON().options.find((o) => o.name === 'katilimcilar');
    expect(sub.options).toEqual([
      expect.objectContaining({ name: 'turnuva', required: true, autocomplete: true }),
      expect.objectContaining({ name: 'sayfa', min_value: 1 }),
    ]);
  });
});

describe('/turnuva kayit-kapat', () => {
  let tournamentId;
  beforeEach(async () => {
    await submit(); // duyurusu CHANNEL/MESSAGE olan "Kış Kupası"
    tournamentId = t.db.prepare('SELECT id FROM tournaments').get().id;
  });

  function closeInteraction(memberValue = organizer()) {
    const interaction = fakeInteraction({ memberValue });
    interaction.options = { getSubcommand: () => 'kayit-kapat', getInteger: () => tournamentId };
    const channel = { messages: { edit: vi.fn(async () => {}) } };
    interaction.client = { channels: { fetch: vi.fn(async () => channel) } };
    interaction.channelMock = channel;
    return interaction;
  }

  it('organizatör kapatır: gizli onay, duyuruda 🟡 rozet ve devre dışı butonlar', async () => {
    const interaction = closeInteraction();
    await runCommand(interaction);

    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.embeds[0].data.color).toBe(COLORS.success);
    expect(reply.embeds[0].data.description).toContain('en az 2 katılımcı'); // 0 katılımcı
    expect(t.repos.tournaments.findById(GUILD_A, tournamentId).status).toBe('kayit_kapali');

    const [messageId, payload] = interaction.channelMock.messages.edit.mock.calls[0];
    expect(messageId).toBe(MESSAGE);
    expect(payload.embeds[0].data.fields[0].value).toBe('🟡 Kayıt kapalı');
    const [join, leave] = payload.components[0].toJSON().components;
    expect(join).toMatchObject({ disabled: true, label: 'Katıl' });
    expect(leave.disabled).toBe(true);
  });

  it('2+ katılımcı varsa başlatmayı önerir', async () => {
    for (const id of ['300000000000000081', '300000000000000082']) {
      t.repos.participants.add(GUILD_A, tournamentId, t.repos.players.getOrCreate(id).id, 1);
    }
    const interaction = closeInteraction();
    await runCommand(interaction);
    expect(lastReply(interaction).embeds[0].data.description).toContain('/turnuva baslat');
  });

  it('sunucu yöneticisi başkasının turnuvasının kaydını kapatabilir', async () => {
    await runCommand(closeInteraction(admin()));
    expect(t.repos.tournaments.findById(GUILD_A, tournamentId).status).toBe('kayit_kapali');
  });

  it('başka oyunculara öneri listesinde bu turnuva çıkmaz; yöneticiye çıkar', () => {
    const ac = (user, memberValue) =>
      autocomplete(
        {
          guildId: GUILD_A,
          user: { id: user },
          member: memberValue,
          options: {
            getSubcommand: () => 'kayit-kapat',
            getFocused: () => ({ name: 'turnuva', value: '' }),
          },
        },
        ctx,
      );
    expect(ac(OTHER, player())).toEqual([]);
    expect(ac(ADMIN_ID, admin()).map((c) => c.value)).toEqual([tournamentId]);
  });

  it('turnuvayı açmayan oyuncu kapatamaz; durum ve duyuru değişmez', async () => {
    const interaction = closeInteraction(player());
    await runCommand(interaction);
    expect(lastReply(interaction).embeds[0].data.color).toBe(COLORS.error);
    expect(t.repos.tournaments.findById(GUILD_A, tournamentId).status).toBe('kayit_acik');
    expect(interaction.channelMock.messages.edit).not.toHaveBeenCalled();
  });

  it('ikinci kez kapatma ne yapılacağını söyler', async () => {
    await runCommand(closeInteraction());
    const again = closeInteraction();
    await runCommand(again);
    expect(lastReply(again).embeds[0].data.description).toContain('zaten kapalı');
  });

  it('öneri listesinde yalnızca kaydı açık turnuvalar', () => {
    const closed = t.repos.tournaments.create(GUILD_A, {
      name: 'Kapalı',
      maxParticipants: 4,
      createdBy: ORGANIZER,
    });
    t.repos.tournaments.transitionStatus(GUILD_A, closed, 'kayit_acik', 'kayit_kapali');
    const choices = autocomplete(
      {
        guildId: GUILD_A,
        user: { id: ORGANIZER },
        options: {
          getSubcommand: () => 'kayit-kapat',
          getFocused: () => ({ name: 'turnuva', value: '' }),
        },
      },
      ctx,
    );
    expect(choices).toEqual([{ name: '🟢 Kayıt açık · Kış Kupası', value: tournamentId }]);
  });
});

describe('/turnuva iptal', () => {
  let tournamentId;
  beforeEach(async () => {
    await submit(); // duyurusu CHANNEL/MESSAGE olan "Kış Kupası"
    tournamentId = t.db.prepare('SELECT id FROM tournaments').get().id;
  });

  function cancelCommand({ memberValue = organizer(), reason = '<@&1> Yetersiz katılım' } = {}) {
    const interaction = fakeInteraction({ memberValue });
    interaction.options = {
      getSubcommand: () => 'iptal',
      getInteger: () => tournamentId,
      getString: () => reason,
    };
    return interaction;
  }
  function press(customId, memberValue = organizer()) {
    const interaction = fakeInteraction({ memberValue, customId });
    interaction.update = vi.fn(async () => {
      interaction.replied = true;
    });
    const channel = { messages: { edit: vi.fn(async () => {}) } };
    interaction.client = { channels: { fetch: vi.fn(async () => channel) } };
    interaction.channelMock = channel;
    return interaction;
  }
  async function ask(options) {
    const interaction = cancelCommand(options);
    await runCommand(interaction);
    const reply = lastReply(interaction);
    const [confirm, cancel] = reply.components?.[0]?.toJSON().components ?? [];
    return { reply, confirm, cancel };
  }
  const status = () => t.repos.tournaments.findById(GUILD_A, tournamentId).status;

  it('1. adım: ne olacağını açıklar; 🗑️ İptal et (Danger) / ↩️ Vazgeç; durum değişmez', async () => {
    const { reply, confirm, cancel } = await ask();
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.allowedMentions).toEqual({ parse: [] });
    const embed = reply.embeds[0].data;
    expect(embed.color).toBe(COLORS.warning);
    expect(embed.description).toContain('geri alınamaz');
    expect(embed.description).toContain('Yetersiz katılım');
    expect(confirm).toMatchObject({ label: 'İptal et', style: ButtonStyle.Danger });
    expect(cancel).toMatchObject({ label: 'Vazgeç', style: ButtonStyle.Secondary });
    expect(confirm.custom_id).toMatch(/^turnuva:iptal-onayla:[0-9a-f]{16}$/);
    expect(status()).toBe('kayit_acik');
  });

  it('onay: mesaj güncellenir, kanala herkese açık iptal duyurusu, turnuva duyurusu 🔴', async () => {
    const { confirm } = await ask();
    const interaction = press(confirm.custom_id);
    await handleButton(interaction, commands, ctx, quietLogger());

    expect(status()).toBe('iptal');
    const updated = interaction.update.mock.calls[0][0];
    expect(updated.components).toEqual([]);
    expect(updated.embeds[0].data.color).toBe(COLORS.success);

    const notice = lastFollowUp(interaction);
    expect(notice.flags).toBeUndefined(); // herkes görür
    expect(notice.allowedMentions).toEqual({ parse: [] });
    expect(notice.embeds[0].data.description).toContain('Yetersiz katılım');
    expect(notice.embeds[0].data.description).toContain(`<@${ORGANIZER}>`);

    const payload = interaction.channelMock.messages.edit.mock.calls[0][1];
    expect(payload.embeds[0].data.fields[0].value).toBe('🔴 İptal');
    expect(payload.components[0].toJSON().components.every((b) => b.disabled)).toBe(true);
  });

  it('ikinci basış işlem yapmaz ve bilgilendirir', async () => {
    const { confirm } = await ask();
    await handleButton(press(confirm.custom_id), commands, ctx, quietLogger());
    const again = press(confirm.custom_id);
    await handleButton(again, commands, ctx, quietLogger());
    expect(again.update.mock.calls[0][0].embeds[0].data.description).toContain(
      'artık geçerli değil',
    );
    expect(again.followUp).not.toHaveBeenCalled();
  });

  it('Vazgeç: hiçbir şey değişmez, onay artık kullanılamaz', async () => {
    const { confirm, cancel } = await ask();
    const interaction = press(cancel.custom_id);
    await handleButton(interaction, commands, ctx, quietLogger());
    expect(interaction.update.mock.calls[0][0].components).toEqual([]);
    await handleButton(press(confirm.custom_id), commands, ctx, quietLogger());
    expect(status()).toBe('kayit_acik');
  });

  it('yetkisiz kullanıcıya onay bile gösterilmez', async () => {
    const { reply, confirm } = await ask({ memberValue: player() });
    expect(reply.embeds[0].data.color).toBe(COLORS.error);
    expect(confirm).toBeUndefined();
  });

  it('başka biri onay butonuna basarsa iptal yapılmaz', async () => {
    const { confirm } = await ask();
    const interaction = press(confirm.custom_id, player());
    await handleButton(interaction, commands, ctx, quietLogger());
    expect(interaction.update.mock.calls[0][0].embeds[0].data.color).toBe(COLORS.error);
    expect(status()).toBe('kayit_acik');
  });

  it('sunucu yöneticisi başkasının turnuvasını iptal edebilir; izni onay beklerken alınırsa edemez', async () => {
    const { confirm } = await ask({ memberValue: admin() });
    expect(confirm).toBeDefined();
    const lost = press(confirm.custom_id, member({ userId: ADMIN_ID }));
    await handleButton(lost, commands, ctx, quietLogger());
    expect(lost.update.mock.calls[0][0].embeds[0].data.description).toContain('yalnızca onu açan');
    expect(status()).toBe('kayit_acik');

    const again = await ask({ memberValue: admin() });
    await handleButton(press(again.confirm.custom_id, admin()), commands, ctx, quietLogger());
    expect(status()).toBe('iptal');
  });

  it('sebep boşsa hangi parametrenin hatalı olduğunu söyler', async () => {
    const { reply } = await ask({ reason: '   ' });
    expect(reply.embeds[0].data.description).toContain('**sebep**');
  });

  it('öneri listesinde bitmiş turnuvalar yok', () => {
    t.repos.tournaments.cancel(GUILD_A, tournamentId, 'x');
    const open = t.repos.tournaments.create(GUILD_A, {
      name: 'Açık',
      maxParticipants: 4,
      createdBy: ORGANIZER,
    });
    const choices = autocomplete(
      {
        guildId: GUILD_A,
        user: { id: ORGANIZER },
        options: {
          getSubcommand: () => 'iptal',
          getFocused: () => ({ name: 'turnuva', value: '' }),
        },
      },
      ctx,
    );
    expect(choices.map((c) => c.value)).toEqual([open]);
  });
});

describe('/turnuva baslat', () => {
  let tournamentId;
  beforeEach(async () => {
    await submit(); // duyurusu CHANNEL/MESSAGE olan "Kış Kupası"
    tournamentId = t.db.prepare('SELECT id FROM tournaments').get().id;
  });

  /** n katılımcı ekler; osu! adları oyuncu1, oyuncu2 … */
  function addPlayers(n) {
    for (let i = 1; i <= n; i++) {
      const p = t.repos.players.getOrCreate(`3000000000000009${String(i).padStart(2, '0')}`);
      t.repos.players.linkOsuAccount(p.id, {
        osuUserId: 9000 + i,
        username: `oyuncu${i}`,
        countryCode: 'TR',
        rank: 1000 * i,
        pp: 1000,
        avatarUrl: null,
      });
      t.repos.participants.add(GUILD_A, tournamentId, p.id, 1000 * i);
    }
  }
  function startCommand(memberValue = organizer()) {
    const interaction = fakeInteraction({ memberValue });
    interaction.options = { getSubcommand: () => 'baslat', getInteger: () => tournamentId };
    return interaction;
  }
  function press(customId, { memberValue = organizer(), createdTimestamp = Date.now() } = {}) {
    const interaction = fakeInteraction({ memberValue, customId });
    interaction.message = { id: '700000000000000099', createdTimestamp };
    interaction.update = vi.fn(async () => {
      interaction.replied = true;
    });
    interaction.deferUpdate = vi.fn(async () => {
      interaction.deferred = true;
    });
    const channel = { messages: { edit: vi.fn(async () => {}) } };
    interaction.client = { channels: { fetch: vi.fn(async () => channel) } };
    interaction.channelMock = channel;
    return interaction;
  }
  async function ask(memberValue) {
    const interaction = startCommand(memberValue);
    await runCommand(interaction);
    const reply = lastReply(interaction);
    const [confirm, cancel] = reply.components?.[0]?.toJSON().components ?? [];
    return { reply, confirm, cancel };
  }
  const status = () => t.repos.tournaments.findById(GUILD_A, tournamentId).status;
  const matchCount = () => t.db.prepare('SELECT COUNT(*) AS n FROM matches').get().n;
  const lastEdit = (interaction) => interaction.editReply.mock.calls.at(-1)[0];

  it('1. adım: tur ve bay sayısını açıklar, ▶️ Başlat / ↩️ Vazgeç; hiçbir şey değişmez', async () => {
    addPlayers(5);
    const { reply, confirm, cancel } = await ask();
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    const embed = reply.embeds[0].data;
    expect(embed.color).toBe(COLORS.warning);
    expect(embed.description).toContain('**3** turluk');
    expect(embed.description).toContain('**3** oyuncu ilk turu bay');
    expect(embed.description).toContain('kayıt da kapanır');
    expect(embed.description).toContain('geri alınamaz');
    expect(confirm).toMatchObject({ label: 'Başlat', style: ButtonStyle.Success });
    expect(confirm.custom_id).toBe(`turnuva:baslat-onayla:${tournamentId}`);
    expect(cancel).toMatchObject({ label: 'Vazgeç', style: ButtonStyle.Secondary });
    expect(status()).toBe('kayit_acik');
    expect(matchCount()).toBe(0);
  });

  it('yetkisiz kullanıcı baslat kullanamaz: onay bile gösterilmez', async () => {
    addPlayers(4);
    const { reply, confirm } = await ask(player());
    expect(reply.embeds[0].data.color).toBe(COLORS.error);
    expect(confirm).toBeUndefined();
  });

  it('yetkisiz kullanıcı onay butonuna bassa bile turnuva başlamaz', async () => {
    addPlayers(4);
    const interaction = press(`turnuva:baslat-onayla:${tournamentId}`, { memberValue: player() });
    await handleButton(interaction, commands, ctx, quietLogger());
    expect(lastEdit(interaction).embeds[0].data.color).toBe(COLORS.error);
    expect(status()).toBe('kayit_acik');
    expect(matchCount()).toBe(0);
  });

  it.each([0, 1])('%i katılımcıyla başlatılamaz ve ne yapılacağı söylenir', async (n) => {
    addPlayers(n);
    const { reply, confirm } = await ask();
    expect(reply.embeds[0].data.description).toContain('en az 2 katılımcı');
    expect(confirm).toBeUndefined();
  });

  it('onay: ağaç üretilir, durum 🔵, kanala ilk tur duyurusu, turnuva duyurusu güncellenir', async () => {
    addPlayers(5);
    const interaction = press(`turnuva:baslat-onayla:${tournamentId}`);
    await handleButton(interaction, commands, ctx, quietLogger());

    expect(status()).toBe('devam_ediyor');
    expect(matchCount()).toBe(7); // 8'lik ağaç
    const edited = lastEdit(interaction);
    expect(edited.components).toEqual([]);
    expect(edited.embeds[0].data.color).toBe(COLORS.success);

    const notice = lastFollowUp(interaction);
    expect(notice.flags).toBeUndefined(); // herkes görür
    expect(notice.allowedMentions).toEqual({ parse: [] });
    const text = notice.embeds[0].data.description;
    expect(text).toContain('**Çeyrek Final**');
    expect(text).toContain('oyuncu4');
    expect(text).toContain('vs');
    expect(text.match(/BAY/g)).toHaveLength(3);

    const payload = interaction.channelMock.messages.edit.mock.calls[0][1];
    expect(payload.embeds[0].data.fields[0].value).toBe('🔵 Devam ediyor');
    expect(payload.components[0].toJSON().components.every((b) => b.disabled)).toBe(true);
  });

  it('ikinci basış ağacı yeniden üretmez', async () => {
    addPlayers(2);
    await handleButton(
      press(`turnuva:baslat-onayla:${tournamentId}`),
      commands,
      ctx,
      quietLogger(),
    );
    const again = press(`turnuva:baslat-onayla:${tournamentId}`);
    await handleButton(again, commands, ctx, quietLogger());
    expect(lastEdit(again).embeds[0].data.description).toContain('zaten başladı');
    expect(again.followUp).not.toHaveBeenCalled();
    expect(matchCount()).toBe(1);
  });

  it('süresi dolan onay işlem yapmaz', async () => {
    addPlayers(2);
    const interaction = press(`turnuva:baslat-onayla:${tournamentId}`, {
      createdTimestamp: Date.now() - 6 * 60_000,
    });
    await handleButton(interaction, commands, ctx, quietLogger());
    expect(lastEdit(interaction).embeds[0].data.description).toContain('süresi doldu');
    expect(status()).toBe('kayit_acik');
  });

  it('Vazgeç: hiçbir şey değişmez', async () => {
    addPlayers(2);
    const interaction = press(`turnuva:baslat-vazgec:${tournamentId}`);
    await handleButton(interaction, commands, ctx, quietLogger());
    expect(interaction.update.mock.calls[0][0].components).toEqual([]);
    expect(status()).toBe('kayit_acik');
  });

  it('bitmiş turnuva başlatılamaz', async () => {
    addPlayers(2);
    t.repos.tournaments.cancel(GUILD_A, tournamentId, 'x');
    const { reply } = await ask();
    expect(reply.embeds[0].data.description).toContain('başlatılamaz');
  });

  it('öneri listesinde kaydı açık ve kapalı turnuvalar', () => {
    const closed = t.repos.tournaments.create(GUILD_A, {
      name: 'Kapalı',
      maxParticipants: 4,
      createdBy: ORGANIZER,
    });
    t.repos.tournaments.transitionStatus(GUILD_A, closed, 'kayit_acik', 'kayit_kapali');
    const done = t.repos.tournaments.create(GUILD_A, {
      name: 'İptal',
      maxParticipants: 4,
      createdBy: ORGANIZER,
    });
    t.repos.tournaments.cancel(GUILD_A, done, 'x');
    const choices = autocomplete(
      {
        guildId: GUILD_A,
        user: { id: ORGANIZER },
        options: {
          getSubcommand: () => 'baslat',
          getFocused: () => ({ name: 'turnuva', value: '' }),
        },
      },
      ctx,
    );
    expect(choices.map((c) => c.value).sort()).toEqual([tournamentId, closed].sort());
  });
});

describe('/turnuva bilgi', () => {
  let tournamentId;
  beforeEach(() => {
    tournamentId = t.repos.tournaments.create(GUILD_A, {
      name: 'Bilgi Kupası',
      description: '@everyone hoş geldiniz',
      maxParticipants: 8,
      bestOf: 3,
      createdBy: ORGANIZER,
    });
  });

  function infoInteraction({ guildId = GUILD_A } = {}) {
    const interaction = fakeInteraction({ memberValue: player() });
    interaction.guildId = guildId;
    interaction.options = { getSubcommand: () => 'bilgi', getInteger: () => tournamentId };
    return interaction;
  }

  it('herkes kullanabilir; gizli yanıt, bahsetme kapalı, 👤 Katılımcılar butonu', async () => {
    const interaction = infoInteraction();
    await runCommand(interaction);

    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.allowedMentions).toEqual({ parse: [] });
    const embed = reply.embeds[0].data;
    expect(embed.title).toBe('🏆 Bilgi Kupası');
    expect(embed.fields.map((f) => f.value)).toEqual(
      expect.arrayContaining(['🟢 Kayıt açık', '0 / 8', 'BO3', 'Sınır yok']),
    );
    expect(embed.description).toContain(`<@${ORGANIZER}>`);
    const [button] = reply.components[0].toJSON().components;
    expect(button).toMatchObject({
      label: 'Katılımcılar',
      style: ButtonStyle.Secondary,
      custom_id: `turnuva:sayfa:${tournamentId}-1`,
    });
  });

  it('👤 Katılımcılar butonu aynı mesajı listenin 1. sayfasıyla değiştirir', async () => {
    const press = fakeInteraction({
      memberValue: player(),
      customId: `turnuva:sayfa:${tournamentId}-1`,
    });
    press.update = vi.fn(async () => {});
    press.isButton = () => true;
    await handleButton(press, commands, ctx, quietLogger());
    const payload = press.update.mock.calls[0][0];
    expect(payload.embeds[0].data.title).toContain('Katılımcılar');
    expect(payload.embeds[0].data.description).toContain('Henüz katılımcı yok');
  });

  it('başka sunucudan bakılamaz', async () => {
    const interaction = infoInteraction({ guildId: '222222222222222222' });
    await runCommand(interaction);
    const reply = lastReply(interaction);
    expect(reply.embeds[0].data.color).toBe(COLORS.error);
    expect(reply.embeds[0].data.description).toContain('bulunamadı');
  });

  it('bilgi: tüm durumlardaki turnuvalar önerilir', () => {
    t.repos.tournaments.cancel(GUILD_A, tournamentId, 'sebep');
    const choices = autocomplete(
      {
        commandName: 'turnuva',
        guildId: GUILD_A,
        options: {
          getSubcommand: () => 'bilgi',
          getFocused: () => ({ name: 'turnuva', value: '' }),
        },
      },
      ctx,
    );
    expect(choices).toEqual([{ name: '🔴 İptal · Bilgi Kupası', value: tournamentId }]);
  });
});

describe('otomatik tamamlama: tüm alt komutlar (görev 11)', () => {
  const subcommandsWithTournament = () =>
    data
      .toJSON()
      .options.filter((sub) => sub.options?.some((o) => o.name === 'turnuva'))
      .map((sub) => [sub.name, sub.options.find((o) => o.name === 'turnuva')]);

  it('turnuva seçeneği olan her alt komutta öneri açık ve seçenek zorunlu tam sayı', () => {
    const subs = subcommandsWithTournament();
    expect(subs.map(([name]) => name).sort()).toEqual(
      ['ayril', 'baslat', 'bilgi', 'iptal', 'katil', 'katilimcilar', 'kayit-kapat'].sort(),
    );
    for (const [, option] of subs) {
      expect(option).toMatchObject({ type: 4, required: true, autocomplete: true, min_value: 1 });
    }
  });

  it('her alt komut önerisi yalnızca bu sunucunun turnuvalarını, Türkçe aramayla verir', () => {
    const mine = t.repos.tournaments.create(GUILD_A, {
      name: 'Kış Kupası',
      maxParticipants: 4,
      createdBy: ORGANIZER,
    });
    t.repos.tournaments.create('222222222222222222', {
      name: 'Kış Kupası',
      maxParticipants: 4,
      createdBy: ORGANIZER,
    });
    // ayril önerisi kişiye özel: kişi bu sunucudaki turnuvaya kayıtlı olsun.
    const me = t.repos.players.getOrCreate(ORGANIZER);
    t.repos.participants.add(GUILD_A, mine, me.id, null);

    for (const [subcommand] of subcommandsWithTournament()) {
      const choices = autocomplete(
        {
          guildId: GUILD_A,
          user: { id: ORGANIZER },
          options: {
            getSubcommand: () => subcommand,
            getFocused: () => ({ name: 'turnuva', value: 'KIS' }),
          },
        },
        ctx,
      );
      expect(choices, subcommand).toEqual([{ name: '🟢 Kayıt açık · Kış Kupası', value: mine }]);
    }
  });

  it('turnuva dışındaki bir seçenekte öneri verilmez', () => {
    t.repos.tournaments.create(GUILD_A, { name: 'Kupa', maxParticipants: 4, createdBy: ORGANIZER });
    const choices = autocomplete(
      {
        guildId: GUILD_A,
        user: { id: ORGANIZER },
        options: {
          getSubcommand: () => 'katilimcilar',
          getFocused: () => ({ name: 'sayfa', value: '1' }),
        },
      },
      ctx,
    );
    expect(choices).toEqual([]);
  });
});

describe('turnuva otomatik tamamlama', () => {
  function acInteraction({ subcommand = 'katil', value = '', guildId = GUILD_A } = {}) {
    return {
      commandName: 'turnuva',
      guildId,
      options: {
        getSubcommand: () => subcommand,
        getFocused: () => ({ name: 'turnuva', value }),
      },
      respond: vi.fn(async () => {}),
    };
  }
  const create = (guildId, name) =>
    t.repos.tournaments.create(guildId, { name, maxParticipants: 8, createdBy: ORGANIZER });

  it('katil: yalnızca bu sunucunun kaydı açık turnuvaları, rozetli ad → kimlik', async () => {
    const open = create(GUILD_A, 'Açık Kupa');
    const closed = create(GUILD_A, 'Kapalı Kupa');
    t.repos.tournaments.transitionStatus(GUILD_A, closed, 'kayit_acik', 'kayit_kapali');
    create('222222222222222222', 'Başka Sunucu Kupası');

    const interaction = acInteraction();
    await handleAutocomplete(interaction, commands, ctx, quietLogger());
    expect(interaction.respond).toHaveBeenCalledWith([
      { name: '🟢 Kayıt açık · Açık Kupa', value: open },
    ]);
  });

  it('yazılan metne göre süzer', async () => {
    create(GUILD_A, 'Kış Kupası');
    create(GUILD_A, 'Yaz Kupası');
    const choices = autocomplete(acInteraction({ value: 'yaz' }), ctx);
    expect(choices.map((c) => c.name)).toEqual(['🟢 Kayıt açık · Yaz Kupası']);
  });

  it('ayril: yalnızca kişinin kayıtlı olduğu ve kaydı açık turnuvalar', async () => {
    const me = t.repos.players.getOrCreate(ORGANIZER);
    const joined = create(GUILD_A, 'Kayıtlı Kupa');
    const closed = create(GUILD_A, 'Kapanmış Kupa');
    create(GUILD_A, 'Kayıtsız Kupa');
    t.repos.participants.add(GUILD_A, joined, me.id, null);
    t.repos.participants.add(GUILD_A, closed, me.id, null);
    t.repos.tournaments.transitionStatus(GUILD_A, closed, 'kayit_acik', 'kayit_kapali');

    const interaction = { ...acInteraction({ subcommand: 'ayril' }), user: { id: ORGANIZER } };
    expect(autocomplete(interaction, ctx)).toEqual([
      { name: '🟢 Kayıt açık · Kayıtlı Kupa', value: joined },
    ]);
    const filtered = {
      ...acInteraction({ subcommand: 'ayril', value: 'KIŞ' }),
      user: { id: ORGANIZER },
    };
    expect(autocomplete(filtered, ctx)).toEqual([]);
  });

  it('ayril: oyuncu kaydı olmayan kişiye boş liste', () => {
    const interaction = {
      ...acInteraction({ subcommand: 'ayril' }),
      user: { id: '300000000000000077' },
    };
    expect(autocomplete(interaction, ctx)).toEqual([]);
  });

  it('katilimcilar: tüm durumlardaki turnuvalar önerilir', () => {
    const open = create(GUILD_A, 'Açık');
    const cancelled = create(GUILD_A, 'İptal Edilen');
    t.repos.tournaments.cancel(GUILD_A, cancelled, 'deneme');
    const names = autocomplete(acInteraction({ subcommand: 'katilimcilar' }), ctx);
    expect(names.map((c) => c.value).sort()).toEqual([open, cancelled].sort());
    expect(names.map((c) => c.name)).toContain('🔴 İptal · İptal Edilen');
  });

  it('bilinmeyen alt komut veya sunucu yoksa boş liste', () => {
    create(GUILD_A, 'Kupa');
    expect(autocomplete(acInteraction({ subcommand: 'olustur' }), ctx)).toEqual([]);
    expect(autocomplete(acInteraction({ guildId: null }), ctx)).toEqual([]);
  });
});
