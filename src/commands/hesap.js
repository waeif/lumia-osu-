/**
 * /hesap — osu! hesap bağlantısı. Komut yalnızca girdiyi alır; iş kuralları accountService'te.
 * Tüm yanıtlar yalnızca komutu kullanan kişiye görünür (ephemeral).
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import { EMOJI } from '../lib/constants.js';
import { accountLinkedEmbed, verificationEmbed } from '../lib/embeds.js';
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
    default:
      throw new Error(`Bilinmeyen alt komut: ${interaction.options.getSubcommand()}`);
  }
}

/** Butonlar: ✅ Doğrula, `/hesap dogrula` ile aynı işi yapar. */
export const buttons = {
  /** @param {import('discord.js').ButtonInteraction} interaction */
  dogrula: (interaction, ctx) => dogrula(interaction, ctx),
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
