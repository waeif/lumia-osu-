/**
 * /eslestir mod:<1v1|2v2> — eşleştirme kuyruğuna girer (Faz 7). Bağlı osu! hesabı şarttır.
 * Maçlar osu! lobisinde oynanır (Faz 9): Lumia osu!'ya bağlı değilse veya sunucuda havuz yoksa
 * kuyruğa alınmaz.
 * Yanıt yalnızca kişiye görünür: mod, ELO, şu anki aralık, bekleyen sayısı ve
 * ❌ Kuyruktan çık butonu. Eşleşme duyurusu kanala gider (kuyruk servisi).
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import { EMOJI, MODE_BADGES } from '../lib/constants.js';
import { infoEmbed } from '../lib/embeds.js';
import { requireGuild } from '../lib/permissions.js';
import { leftQueueEmbed, queueStatusEmbed } from '../lib/rankedEmbeds.js';
import { UserError } from '../lib/errors.js';
import { notConnectedError } from '../services/lobbyManager.js';

const NO_MENTIONS = Object.freeze({ parse: [] });

/** ❌ Kuyruktan çık butonu. Kimlik taşımaz: basan kişi yalnızca kendini çıkarabilir. */
export const LEAVE_BUTTON_ID = 'eslestir:cik';

export const data = new SlashCommandBuilder()
  .setName('eslestir')
  .setDescription('ELO’su yakın rakiplerle eşleşmek için kuyruğa girer')
  .setContexts(InteractionContextType.Guild)
  .addStringOption((option) =>
    option
      .setName('mod')
      .setDescription('Oyun modu')
      .setRequired(true)
      .addChoices(
        { name: MODE_BADGES['1v1'], value: '1v1' },
        { name: `${MODE_BADGES['2v2']} (takım arkadaşı otomatik bulunur)`, value: '2v2' },
      ),
  );

/** @returns {ActionRowBuilder<ButtonBuilder>} */
export function leaveButtonRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(LEAVE_BUTTON_ID)
      .setStyle(ButtonStyle.Danger)
      .setEmoji(EMOJI.error)
      .setLabel('Kuyruktan çık'),
  );
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  requireGuild(interaction);
  const mode = interaction.options.getString('mod', true);
  if (mode !== '1v1' && mode !== '2v2') {
    throw new UserError('`mod` seçeneği geçersiz.', 'Listeden **1v1** veya **2v2** seç.');
  }
  const blocked = ctx.lobbies ? ctx.lobbies.readiness(interaction.guildId) : notConnectedError();
  if (blocked) throw blocked;
  const status = ctx.queue.join({
    guildId: interaction.guildId,
    discordId: interaction.user.id,
    mode,
    channelId: interaction.channelId ?? null,
  });
  await interaction.reply({
    embeds: [queueStatusEmbed(status, { joined: true })],
    components: [leaveButtonRow()],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
}

export const buttons = {
  /**
   * ❌ Kuyruktan çık: basan kişinin KENDİ kuyruk kaydı çıkarılır (customId'ye güvenilmez).
   * Kuyrukta değilse (eşleşti, çıktı veya bot yeniden başladı) bilgilendirilir; buton kalkar.
   * @param {import('discord.js').ButtonInteraction} interaction
   * @param {import('../lib/commandLoader.js').CommandContext} ctx
   */
  async cik(interaction, ctx) {
    const status = ctx.queue.status({ discordId: interaction.user.id });
    const embed = status
      ? leftQueueEmbed(ctx.queue.leave({ discordId: interaction.user.id }))
      : infoEmbed(
          `${EMOJI.info} Zaten kuyrukta değilsin`,
          'Eşleşmiş, kuyruktan çıkmış ya da bot yeniden başlatılmış olabilir. Tekrar girmek için `/eslestir` yaz.',
        );
    await interaction.update({ embeds: [embed], components: [], allowedMentions: NO_MENTIONS });
  },
};
