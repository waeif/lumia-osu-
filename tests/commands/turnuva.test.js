import { ButtonStyle, MessageFlags, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAnnouncement,
  buildCreateModal,
  buttons,
  CREATE_FIELDS,
  CREATE_MODAL_ID,
  data,
  execute,
  modals,
} from '../../src/commands/turnuva.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { handleModal } from '../../src/interactions/modalHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { createTournamentService } from '../../src/services/tournamentService.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';

const ORGANIZER = '300000000000000001';
const ADMIN_ID = '300000000000000002';
const ORG_ROLE = '500000000000000001';
const CHANNEL = '600000000000000001';
const MESSAGE = '700000000000000001';

let t, ctx, commands;
beforeEach(() => {
  t = createTestDb();
  t.repos.guildSettings.setOrganizerRole(GUILD_A, ORG_ROLE, ADMIN_ID);
  ctx = { repos: t.repos, tournaments: createTournamentService({ repos: t.repos }) };
  commands = new Map([['turnuva', { data, execute, modals, buttons }]]);
});
afterEach(() => t.close());

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

const member = ({ roles = [], perms = [] } = {}) => ({
  permissions: new PermissionsBitField(perms),
  roles: { cache: new Map(roles.map((id) => [id, { id }])) },
});
const organizer = () => member({ roles: [ORG_ROLE] });
const player = () => member();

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
    user: { id: ORGANIZER },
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
  it('organizatöre formu açar', async () => {
    const interaction = fakeInteraction();
    await runCommand(interaction);
    expect(interaction.showModal).toHaveBeenCalledOnce();
    expect(interaction.reply).not.toHaveBeenCalled();
  });

  it('sunucu yöneticisi rol olmadan da formu açabilir', async () => {
    const interaction = fakeInteraction({
      memberValue: member({ perms: [PermissionFlagsBits.ManageGuild] }),
    });
    await runCommand(interaction);
    expect(interaction.showModal).toHaveBeenCalledOnce();
  });

  it('yetkisiz kullanıcıya form açılmaz, ephemeral hata gösterilir', async () => {
    const interaction = fakeInteraction({ memberValue: player() });
    await runCommand(interaction);
    expect(interaction.showModal).not.toHaveBeenCalled();
    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.embeds[0].data.color).toBe(COLORS.error);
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

  it('organizatöre yalnızca kendisinin göreceği onay gider', async () => {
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

  it('yetki gönderimde yeniden kontrol edilir (form açıkken rol alınmış olabilir)', async () => {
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

  it('aynı adla ikinci turnuva reddedilir', async () => {
    await submit();
    const interaction = await submit();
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

describe('duyuru butonları (geçici)', () => {
  it.each(['katil', 'ayril'])('%s: basan kişi gizli bir bilgi mesajı alır', async (action) => {
    const interaction = fakeInteraction({ customId: `turnuva:${action}:1` });
    await buttons[action](interaction, ctx, '1');
    const reply = lastReply(interaction);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.embeds[0].data.color).toBe(COLORS.info);
  });
});
