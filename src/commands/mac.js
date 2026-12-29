/**
 * /mac iptal — bitmemiş maçın iptali: iki takım da onaylarsa maç iptal edilir, ELO değişmez.
 *   İstek kanala gider; rakip takım 🗑️ İptali onayla ile kabul eder (veya o da `/mac iptal` yazar).
 *   İstek 5 dk geçerlidir. 24 saatte sonuçlanmayan maç zaten otomatik iptal edilir.
 *   Basan kişi ve istek her basışta veritabanından/bellekten yeniden kontrol edilir.
 *
 * Elle sonuç bildirme (`/mac sonuc`) Faz 9'da kaldırıldı: sonuç ve ELO yalnızca osu! lobisinden,
 * BanchoBot'un skorlarından yazılır. Eski bildirim mesajlarındaki butonlar artık işlemez.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  InteractionContextType,
  SlashCommandBuilder,
} from 'discord.js';
import { requireGuild } from '../lib/permissions.js';
import { rankedCancelledEmbed, rankedCancelRequestedEmbed } from '../lib/rankedEmbeds.js';

export const data = new SlashCommandBuilder()
  .setName('mac')
  .setDescription('Eşleştirme maçın')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('iptal')
      .setDescription(
        'Bitmemiş maçının iptalini ister; rakip takım da onaylarsa iptal (ELO değişmez)',
      ),
  );

/**
 * @param {string} key cancelKey
 * @returns {ActionRowBuilder<ButtonBuilder>}
 */
export function cancelButtons(key) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`mac:iptal-onayla:${key}`)
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🗑️')
      .setLabel('İptali onayla'),
  );
}

/**
 * Yalnızca verilen kişileri (maçın oyuncuları) etiketleyen içerik (`allowedMentions.users`).
 * @param {string[]} userIds
 */
const mentionPayload = (userIds) => ({
  content: userIds.map((id) => `<@${id}>`).join(' '),
  allowedMentions: { parse: [], users: userIds },
});

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  requireGuild(interaction);
  const outcome = ctx.ranked.requestCancel({
    guildId: interaction.guildId,
    discordId: interaction.user.id,
  });
  const { match } = outcome;
  if (outcome.kind === 'cancelled') {
    ctx.lobbies?.matchEnded(interaction.guildId, match.id);
    await interaction.reply({
      ...mentionPayload(match.players.map((p) => p.discordId)),
      embeds: [rankedCancelledEmbed(match)],
    });
    return;
  }
  const opponents = match.players.filter((p) => p.team !== outcome.team).map((p) => p.discordId);
  await interaction.reply({
    ...mentionPayload(opponents),
    embeds: [
      rankedCancelRequestedEmbed(match, {
        requesterId: interaction.user.id,
        team: outcome.team,
        expiresAt: outcome.expiresAt,
      }),
    ],
    components: [cancelButtons(outcome.key)],
  });
}

export const buttons = {
  /**
   * 🗑️ İptali onayla: rakip takımdan biri. Maç iptal edilir (ELO değişmez), buton kalkar.
   * @param {import('discord.js').ButtonInteraction} interaction
   * @param {import('../lib/commandLoader.js').CommandContext} ctx
   * @param {string | null} key
   */
  async 'iptal-onayla'(interaction, ctx, key) {
    requireGuild(interaction);
    const { match } = ctx.ranked.confirmCancel({
      guildId: interaction.guildId,
      key,
      discordId: interaction.user.id,
    });
    ctx.lobbies?.matchEnded(interaction.guildId, match.id);
    await interaction.update({
      content: '',
      embeds: [rankedCancelledEmbed(match)],
      components: [],
      allowedMentions: { parse: [] },
    });
  },
};
