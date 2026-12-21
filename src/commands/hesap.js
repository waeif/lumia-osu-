/**
 * /hesap — osu! hesap bağlantısı. Komut yalnızca girdiyi alır; iş kuralları accountService'te.
 * Tüm yanıtlar yalnızca komutu kullanan kişiye görünür (ephemeral).
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  escapeMarkdown,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import { refreshAnnouncement } from '../lib/announcements.js';
import { CONFIRM_TIMEOUT_MS, EMOJI } from '../lib/constants.js';
import {
  accountLinkedEmbed,
  errorEmbed,
  infoEmbed,
  successEmbed,
  verificationEmbed,
  warningEmbed,
} from '../lib/embeds.js';
import { UserError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { OSU_SETTINGS_URL } from '../services/accountService.js';

/** Doğrula butonunun customId'si. Kimlik içermez: doğrulama her zaman basan kişi için yapılır. */
export const VERIFY_BUTTON_ID = 'hesap:dogrula';

const NO_MENTIONS = Object.freeze({ parse: [] });

export const data = new SlashCommandBuilder()
  .setName('hesap')
  .setDescription('osu! hesap bağlantını yönetir')
  .addSubcommand((sub) =>
    sub
      .setName('bagla')
      .setDescription('osu! hesabını bağlamak için doğrulama kodu verir')
      .addStringOption((option) =>
        option
          .setName('osu_kullanici')
          .setDescription('osu! kullanıcı adın veya sayısal ID numaran')
          .setRequired(true)
          .setMinLength(2)
          .setMaxLength(32),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('dogrula')
      .setDescription('osu! profiline yazdığın kodu kontrol eder ve hesabını bağlar'),
  )
  .addSubcommand((sub) =>
    sub.setName('kaldir').setDescription('osu! hesap bağlantını kaldırır (onay ister)'),
  );

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  switch (interaction.options.getSubcommand()) {
    case 'bagla':
      return bagla(interaction, ctx);
    case 'dogrula':
      return dogrula(interaction, ctx);
    case 'kaldir':
      return kaldir(interaction, ctx);
    default:
      throw new Error(`Bilinmeyen alt komut: ${interaction.options.getSubcommand()}`);
  }
}

/**
 * Butonlar:
 * - `hesap:dogrula` → `/hesap dogrula` ile aynı iş
 * - `hesap:kaldir-onayla:<discordId>` / `hesap:kaldir-vazgec:<discordId>` → kaldırma onayı
 */
export const buttons = {
  /** @param {import('discord.js').ButtonInteraction} interaction */
  dogrula: (interaction, ctx) => dogrula(interaction, ctx),
  'kaldir-onayla': (interaction, ctx, ownerId) => kaldirOnayla(interaction, ctx, ownerId),
  'kaldir-vazgec': (interaction, _ctx, ownerId) => kaldirVazgec(interaction, ownerId),
};

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function bagla(interaction, ctx) {
  // osu! API çağrısı 1 sn'yi aşabilir → önce "Lumia düşünüyor…"
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { profile, code, expiresAt } = await ctx.account.startLink({
    discordId: interaction.user.id,
    userInput: interaction.options.getString('osu_kullanici', true),
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(VERIFY_BUTTON_ID)
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJI.success)
      .setLabel('Doğrula'),
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setURL(OSU_SETTINGS_URL)
      .setEmoji('⚙️')
      .setLabel('osu! ayarları'),
  );
  await interaction.editReply({
    embeds: [verificationEmbed({ profile, code, expiresAt, settingsUrl: OSU_SETTINGS_URL })],
    components: [row],
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction | import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function dogrula(interaction, ctx) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { profile } = await ctx.account.verifyLink({ discordId: interaction.user.id });
  logger.info(
    { userId: interaction.user.id, osuUserId: profile.osuUserId },
    'osu! hesabı bağlandı',
  );
  await interaction.editReply({
    embeds: [accountLinkedEmbed(profile)],
    components: [],
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * Adım 1: ne olacağını açıklar, ✅ Onayla / ❌ Vazgeç butonlarını gösterir (5 dk geçerli).
 * Veritabanı işlemi hızlı olduğu için defer gerekmez.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function kaldir(interaction, ctx) {
  const { osuUsername, unstartedCount } = ctx.account.prepareUnlink({
    discordId: interaction.user.id,
  });
  const ownerId = interaction.user.id;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`hesap:kaldir-onayla:${ownerId}`)
      .setStyle(ButtonStyle.Danger)
      .setEmoji(EMOJI.success)
      .setLabel('Onayla'),
    new ButtonBuilder()
      .setCustomId(`hesap:kaldir-vazgec:${ownerId}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(EMOJI.error)
      .setLabel('Vazgeç'),
  );
  await interaction.reply({
    embeds: [
      warningEmbed(
        'osu! bağlantını kaldırmak istiyor musun?',
        [
          `**${escapeMarkdown(osuUsername)}** hesabının bağlantısı kaldırılacak.`,
          'ELO puanın ve maç geçmişin **silinmez**.',
          ...(unstartedCount > 0
            ? [`Henüz başlamamış **${unstartedCount}** turnuvadaki kaydın **silinecek**.`]
            : []),
          'Bağlantı olmadan eşleştirme kuyruğuna giremezsin; istediğin zaman `/hesap bagla` ile yeniden bağlayabilirsin.',
          '',
          'Bu onay **5 dakika** geçerlidir.',
        ].join('\n'),
      ),
    ],
    components: [row],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * Onay butonu ortak kontrolleri: butonu basan kişi komutu başlatan kişi mi, süre doldu mu?
 * Sorun varsa kullanıcıyı bilgilendirir ve false döner.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {string | null} ownerId customId'deki kimlik (güvenilmez, yalnızca karşılaştırılır)
 */
async function checkConfirmation(interaction, ownerId) {
  if (ownerId !== interaction.user.id) {
    await interaction.reply({
      embeds: [errorEmbed('Bu onay sana ait değil.', 'Kendi hesabın için `/hesap kaldir` kullan.')],
      flags: MessageFlags.Ephemeral,
      allowedMentions: NO_MENTIONS,
    });
    return false;
  }
  const createdAt = interaction.message?.createdTimestamp ?? 0;
  if (Date.now() - createdAt > CONFIRM_TIMEOUT_MS) {
    await interaction.update({
      embeds: [errorEmbed('Bu onayın süresi doldu.', '`/hesap kaldir` komutunu tekrar çalıştır.')],
      components: [],
      allowedMentions: NO_MENTIONS,
    });
    return false;
  }
  return true;
}

/**
 * Adım 2: bağlantıyı kaldırır. Kurallar (devam eden turnuva) burada YENİDEN kontrol edilir.
 * Sonuç onay mesajının yerine yazılır, butonlar kaldırılır.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {string | null} ownerId
 */
async function kaldirOnayla(interaction, ctx, ownerId) {
  if (!(await checkConfirmation(interaction, ownerId))) return;
  let embed;
  let leftTournaments = [];
  try {
    const result = ctx.account.unlink({ discordId: interaction.user.id });
    leftTournaments = result.leftTournaments;
    logger.info(
      { userId: interaction.user.id, leftTournaments: leftTournaments.length },
      'osu! hesap bağlantısı kaldırıldı',
    );
    const lines = [
      `**${escapeMarkdown(result.osuUsername)}** artık Discord hesabına bağlı değil. ELO ve maç geçmişin korundu.`,
    ];
    if (leftTournaments.length > 0) {
      lines.push(`Başlamamış **${leftTournaments.length}** turnuvadaki kaydın silindi.`);
    }
    lines.push('Yeniden bağlamak için `/hesap bagla` kullanabilirsin.');
    embed = successEmbed('osu! bağlantın kaldırıldı', lines.join('\n'));
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    embed = errorEmbed(error.what, error.next);
  }
  await interaction.update({ embeds: [embed], components: [], allowedMentions: NO_MENTIONS });

  // Ayrıldığı turnuvaların duyurularındaki sayı güncellenir (hata olursa yalnızca günlüğe yazılır).
  for (const { tournament, participantCount } of leftTournaments) {
    await refreshAnnouncement(interaction, tournament, participantCount);
  }
}

/**
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {string | null} ownerId
 */
async function kaldirVazgec(interaction, ownerId) {
  if (!(await checkConfirmation(interaction, ownerId))) return;
  await interaction.update({
    embeds: [infoEmbed('İşlem iptal edildi', 'osu! bağlantın olduğu gibi duruyor.')],
    components: [],
    allowedMentions: NO_MENTIONS,
  });
}
