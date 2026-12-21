/**
 * /ayarlar — sunucu ayarları (yalnızca "Sunucuyu Yönet" izni olanlar).
 * Discord'da komutun gizlenmesi yalnızca görünümdür; yetki her çağrıda sunucu tarafında
 * `requireGuildAdmin` ile yeniden kontrol edilir.
 *
 * - `eslestirme-kanali <kanal>`: eşleşme duyurularının gideceği kanal. Ayarlanmamışsa duyuru,
 *   eşleşen oyunculardan en son kuyruğa girenin kanalına gider.
 */
import {
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { errorEmbed, successEmbed } from '../lib/embeds.js';
import { requireGuildAdmin } from '../lib/permissions.js';

const NO_MENTIONS = Object.freeze({ parse: [] });

/** Botun duyuru atabilmesi için kanalda gereken izinler. */
export const REQUIRED_CHANNEL_PERMISSIONS = Object.freeze([
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
]);

export const data = new SlashCommandBuilder()
  .setName('ayarlar')
  .setDescription('Lumia sunucu ayarları (Sunucuyu Yönet izni gerekir)')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) =>
    sub
      .setName('eslestirme-kanali')
      .setDescription('Eşleşme duyurularının gönderileceği kanalı seçer')
      .addChannelOption((option) =>
        option
          .setName('kanal')
          .setDescription('Duyuruların gideceği metin kanalı')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true),
      ),
  );

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  // Yetki: her çağrıda sunucu tarafında (Discord'daki gizleme yetki sayılmaz).
  requireGuildAdmin(interaction);
  const sub = interaction.options.getSubcommand();
  if (sub === 'eslestirme-kanali') {
    await setMatchmakingChannel(interaction, ctx);
  }
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function setMatchmakingChannel(interaction, ctx) {
  const channel = interaction.options.getChannel('kanal', true);
  const botPermissions =
    typeof channel.permissionsFor === 'function'
      ? channel.permissionsFor(interaction.client.user)
      : null;
  if (botPermissions && !botPermissions.has(REQUIRED_CHANNEL_PERMISSIONS)) {
    await interaction.reply({
      embeds: [
        errorEmbed(
          `Lumia <#${channel.id}> kanalına mesaj gönderemiyor.`,
          'Kanal ayarlarından Lumia’ya **Kanalı Görüntüle**, **Mesaj Gönder** ve **Bağlantı Yerleştir** izinlerini ver, sonra tekrar dene.',
        ),
      ],
      flags: MessageFlags.Ephemeral,
      allowedMentions: NO_MENTIONS,
    });
    return;
  }

  ctx.repos.guildSettings.setMatchmakingChannel(
    interaction.guildId,
    channel.id,
    interaction.user.id,
  );
  ctx.repos.audit.log({
    guildId: interaction.guildId,
    actorId: interaction.user.id,
    action: 'ayar_eslestirme_kanali',
    details: { channelId: channel.id },
  });
  await interaction.reply({
    embeds: [
      successEmbed(
        'Eşleşme kanalı ayarlandı',
        `Eşleşme duyuruları artık <#${channel.id}> kanalına gidecek.`,
      ),
    ],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
}
