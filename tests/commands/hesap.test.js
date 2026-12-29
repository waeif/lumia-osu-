import { ButtonStyle, MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buttons, data, execute, VERIFY_BUTTON_ID } from '../../src/commands/hesap.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { COLORS } from '../../src/lib/constants.js';
import { createAccountService } from '../../src/services/accountService.js';
import { OsuApiError } from '../../src/services/osuApi.js';
import { createTestDb } from '../helpers/db.js';

const ME = '300000000000000001';
const STRANGER = '300000000000000009';
const CODE = 'LUMIA-222222';
const PROFILE = {
  osuUserId: 7562902,
  username: 'mrekk',
  countryCode: 'AU',
  rank: 1,
  pp: 30000,
  avatarUrl: 'https://a.ppy.sh/7562902',
  location: null,
  interests: null,
};

let t, osuApi, ctx, commands;
beforeEach(() => {
  t = createTestDb();
  osuApi = { getUser: vi.fn(async () => PROFILE) };
  let clock = Date.parse('2026-12-16T10:00:00.000Z');
  ctx = {
    repos: t.repos,
    osuApi,
    account: createAccountService({
      repos: t.repos,
      osuApi,
      now: () => (clock += 11_000), // her çağrıda bekleme süresi geçmiş olsun
      randomInt: () => 0,
    }),
  };
  commands = new Map([['hesap', { data, execute, buttons }]]);
});
afterEach(() => t.close());

const quietLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

function fakeInteraction({
  userId = ME,
  subcommand,
  osuUser,
  customId,
  messageCreatedAt = Date.now(),
} = {}) {
  const interaction = {
    message: { createdTimestamp: messageCreatedAt },
    update: vi.fn(async () => {
      interaction.replied = true;
    }),
    commandName: 'hesap',
    customId,
    user: { id: userId },
    guildId: '111111111111111111',
    deferred: false,
    replied: false,
    options: {
      getSubcommand: () => subcommand,
      getString: () => osuUser,
    },
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    deferReply: vi.fn(async () => {
      interaction.deferred = true;
    }),
    editReply: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
  };
  return interaction;
}

const lastEdit = (interaction) => interaction.editReply.mock.calls.at(-1)[0];

describe('/hesap tanımı', () => {
  it('Türkçe alt komutlar ve 2–32 karakterlik osu_kullanici seçeneği', () => {
    const json = data.toJSON();
    expect(json.name).toBe('hesap');
    expect(json.options.map((o) => o.name)).toEqual(['bagla', 'dogrula', 'kaldir']);
    const [option] = json.options[0].options;
    expect(option).toMatchObject({
      name: 'osu_kullanici',
      required: true,
      min_length: 2,
      max_length: 32,
    });
    for (const sub of json.options) expect(sub.description.length).toBeGreaterThan(0);
  });
});

describe('/hesap bagla', () => {
  it('önce defer eder, sonra kodu ve Doğrula butonunu gizli olarak gösterir', async () => {
    const interaction = fakeInteraction({ subcommand: 'bagla', osuUser: 'mrekk' });
    await handleCommand(interaction, commands, ctx, quietLogger());

    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    const payload = lastEdit(interaction);
    expect(payload.allowedMentions).toEqual({ parse: [] });
    const embed = payload.embeds[0].data;
    expect(embed.color).toBe(COLORS.osu);
    expect(embed.description).toContain(CODE);

    const [verify, link] = payload.components[0].toJSON().components;
    expect(verify).toMatchObject({ custom_id: VERIFY_BUTTON_ID, style: ButtonStyle.Success });
    expect(link.style).toBe(ButtonStyle.Link);
  });

  it('var olmayan kullanıcı adında çökmeden uyarı verir', async () => {
    osuApi.getUser.mockRejectedValue(new OsuApiError('not_found', 'x'));
    const interaction = fakeInteraction({ subcommand: 'bagla', osuUser: 'yokboyle' });
    await handleCommand(interaction, commands, ctx, quietLogger());
    expect(lastEdit(interaction).embeds[0].data.description).toContain(
      '"yokboyle" adında bir osu! oyuncusu bulunamadı.',
    );
  });

  it('osu! kapalıysa "birazdan tekrar dene" der', async () => {
    osuApi.getUser.mockRejectedValue(new OsuApiError('unavailable', 'x'));
    const interaction = fakeInteraction({ subcommand: 'bagla', osuUser: 'mrekk' });
    await handleCommand(interaction, commands, ctx, quietLogger());
    expect(lastEdit(interaction).embeds[0].data.description).toBe(
      'osu! şu an yanıt vermiyor.\n→ Birazdan tekrar dene.',
    );
  });
});

describe('Doğrulama (buton ve /hesap dogrula)', () => {
  async function getCode(userId = ME) {
    await handleCommand(
      fakeInteraction({ userId, subcommand: 'bagla', osuUser: 'mrekk' }),
      commands,
      ctx,
      quietLogger(),
    );
  }

  it('profiline kod yazılmışsa Doğrula butonu hesabı bağlar', async () => {
    await getCode();
    osuApi.getUser.mockResolvedValue({ ...PROFILE, location: CODE });

    const interaction = fakeInteraction({ customId: VERIFY_BUTTON_ID });
    await handleButton(interaction, commands, ctx, quietLogger());

    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    const embed = lastEdit(interaction).embeds[0].data;
    expect(embed.color).toBe(COLORS.success);
    expect(embed.description).toContain('mrekk');
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBe(7562902);
  });

  it('kod yazılmadan /hesap dogrula hesabı bağlamaz', async () => {
    await getCode();
    const interaction = fakeInteraction({ subcommand: 'dogrula' });
    await handleCommand(interaction, commands, ctx, quietLogger());

    expect(lastEdit(interaction).embeds[0].data.color).toBe(COLORS.error);
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBeNull();
  });

  it('butona başkası basarsa kodu alan kişinin hesabını bağlamaz', async () => {
    await getCode(ME);
    osuApi.getUser.mockResolvedValue({ ...PROFILE, location: CODE });

    const interaction = fakeInteraction({ userId: STRANGER, customId: VERIFY_BUTTON_ID });
    await handleButton(interaction, commands, ctx, quietLogger());

    expect(lastEdit(interaction).embeds[0].data.description).toContain('Bekleyen bir doğrulama');
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBeNull();
    expect(t.repos.players.findByDiscordId(STRANGER)).toBeUndefined();
  });
});

describe('/hesap kaldir', () => {
  async function linkMe() {
    await handleCommand(
      fakeInteraction({ subcommand: 'bagla', osuUser: 'mrekk' }),
      commands,
      ctx,
      quietLogger(),
    );
    osuApi.getUser.mockResolvedValue({ ...PROFILE, location: CODE });
    await handleButton(
      fakeInteraction({ customId: VERIFY_BUTTON_ID }),
      commands,
      ctx,
      quietLogger(),
    );
  }

  /** /hesap kaldir → dönen butonların customId'leri. */
  async function askToUnlink() {
    const interaction = fakeInteraction({ subcommand: 'kaldir' });
    await handleCommand(interaction, commands, ctx, quietLogger());
    return interaction;
  }

  it('ne olacağını açıklar, Onayla (Danger) ve Vazgeç (Secondary) gösterir', async () => {
    await linkMe();
    const interaction = await askToUnlink();
    const payload = interaction.reply.mock.calls[0][0];

    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.embeds[0].data.color).toBe(COLORS.warning);
    expect(payload.embeds[0].data.description).toContain('silinmez');
    const [confirm, cancel] = payload.components[0].toJSON().components;
    expect(confirm).toMatchObject({
      custom_id: `hesap:kaldir-onayla:${ME}`,
      style: ButtonStyle.Danger,
    });
    expect(cancel).toMatchObject({
      custom_id: `hesap:kaldir-vazgec:${ME}`,
      style: ButtonStyle.Secondary,
    });
    // Henüz hiçbir şey değişmedi
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBe(7562902);
  });

  it('Onayla bağlantıyı kaldırır ve butonları mesajdan kaldırır', async () => {
    await linkMe();
    await askToUnlink();
    const press = fakeInteraction({ customId: `hesap:kaldir-onayla:${ME}` });
    await handleButton(press, commands, ctx, quietLogger());

    const payload = press.update.mock.calls[0][0];
    expect(payload.components).toEqual([]);
    expect(payload.embeds[0].data.color).toBe(COLORS.success);
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBeNull();
  });

  it('başlamamış turnuva kaydı varsa uyarır; onayda kayıt silinir ve duyuru güncellenir', async () => {
    await linkMe();
    const player = t.repos.players.findByDiscordId(ME);
    const guildId = '111111111111111111';
    const tournamentId = t.repos.tournaments.create(guildId, {
      name: 'Kupa',
      maxParticipants: 4,
      createdBy: STRANGER,
    });
    t.repos.tournaments.setAnnouncement(
      guildId,
      tournamentId,
      '600000000000000001',
      '700000000000000001',
    );
    t.repos.participants.add(guildId, tournamentId, player.id, 1);

    const ask = await askToUnlink();
    expect(ask.reply.mock.calls[0][0].embeds[0].data.description).toContain(
      '**1** turnuvadaki kaydın **silinecek**',
    );

    const channel = { messages: { edit: vi.fn(async () => {}) } };
    const press = fakeInteraction({ customId: `hesap:kaldir-onayla:${ME}` });
    press.client = { channels: { fetch: vi.fn(async () => channel) } };
    await handleButton(press, commands, ctx, quietLogger());

    expect(press.update.mock.calls[0][0].embeds[0].data.description).toContain(
      '**1** turnuvadaki kaydın silindi',
    );
    expect(t.repos.participants.count(guildId, tournamentId)).toBe(0);
    const [messageId, payload] = channel.messages.edit.mock.calls[0];
    expect(messageId).toBe('700000000000000001');
    expect(payload.embeds[0].data.fields[1].value).toBe('0 / 4');
  });

  it('Vazgeç hiçbir şeyi değiştirmez', async () => {
    await linkMe();
    const press = fakeInteraction({ customId: `hesap:kaldir-vazgec:${ME}` });
    await handleButton(press, commands, ctx, quietLogger());
    expect(press.update.mock.calls[0][0].embeds[0].data.title).toContain('iptal');
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBe(7562902);
  });

  it('süresi dolmuş onayda işlem yapmaz, bilgilendirir ve butonları kaldırır', async () => {
    await linkMe();
    const press = fakeInteraction({
      customId: `hesap:kaldir-onayla:${ME}`,
      messageCreatedAt: Date.now() - 5 * 60_000 - 1,
    });
    await handleButton(press, commands, ctx, quietLogger());

    const payload = press.update.mock.calls[0][0];
    expect(payload.embeds[0].data.description).toContain('süresi doldu');
    expect(payload.components).toEqual([]);
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBe(7562902);
  });

  it('başkasının onay butonu çalışmaz', async () => {
    await linkMe();
    const press = fakeInteraction({ userId: STRANGER, customId: `hesap:kaldir-onayla:${ME}` });
    await handleButton(press, commands, ctx, quietLogger());

    expect(press.update).not.toHaveBeenCalled();
    expect(press.reply.mock.calls[0][0].embeds[0].data.description).toContain('sana ait değil');
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBe(7562902);
  });

  it('bağlı hesap yoksa onay sormadan /hesap bagla önerir', async () => {
    const interaction = await askToUnlink();
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.components).toBeUndefined();
    expect(payload.embeds[0].data.description).toContain('/hesap bagla');
  });

  it('onay beklerken turnuva başlarsa Onayla yine engellenir', async () => {
    await linkMe();
    await askToUnlink();
    const player = t.repos.players.findByDiscordId(ME);
    const guildId = '111111111111111111';
    const tournamentId = t.repos.tournaments.create(guildId, {
      name: 'Kupa',
      maxParticipants: 4,
      bestOf: 3,
      createdBy: STRANGER,
    });
    t.repos.participants.add(guildId, tournamentId, player.id, 1);
    t.repos.tournaments.transitionStatus(guildId, tournamentId, 'kayit_acik', 'devam_ediyor');

    const press = fakeInteraction({ customId: `hesap:kaldir-onayla:${ME}` });
    await handleButton(press, commands, ctx, quietLogger());

    const payload = press.update.mock.calls[0][0];
    expect(payload.embeds[0].data.color).toBe(COLORS.error);
    expect(payload.components).toEqual([]);
    expect(t.repos.players.findByDiscordId(ME).osuUserId).toBe(7562902);
  });
});
