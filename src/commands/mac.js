/**
 * /mac iptal — bitmemiş maçın iptali: iki takım da onaylarsa maç iptal edilir, ELO değişmez.
 *   İstek kanala gider; rakip takım 🗑️ İptali onayla ile kabul eder (veya o da `/mac iptal` yazar).
 *   İstek 5 dk geçerlidir. 24 saatte sonuçlanmayan maç zaten otomatik iptal edilir.
 * /mac sonuc skor:<kendi–rakip> — eşleştirme maçının geçici sonuç yolu (Faz 7; osu! lobisinden
 * otomatik okuma gelene kadar ve sonra yedek olarak). Kural ve yetki `rankedMatchService` içinde:
 * - Yalnızca maçtaki oyuncu kendi bitmemiş maçını bildirir; skor "kendi takımın – rakip".
 * - Bildirim kanala gider; rakip takım ✅ Onayla (ELO güncellenir) / ⚠️ İtiraz et (sıfırlanır).
 * - Butonlarda basan kişi ve bildirim her basışta veritabanından yeniden kontrol edilir.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  InteractionContextType,
  SlashCommandBuilder,
} from 'discord.js';
import { EMOJI } from '../lib/constants.js';
import { requireGuild } from '../lib/permissions.js';
import {
  rankedCancelledEmbed,
  rankedCancelRequestedEmbed,
  rankedCompletedEmbed,
  rankedDisputedEmbed,
  rankedReportedEmbed,
} from '../lib/rankedEmbeds.js';
import { parseScore } from '../services/rankedMatchService.js';

export const data = new SlashCommandBuilder()
  .setName('mac')
  .setDescription('Eşleştirme maçın')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('sonuc')
      .setDescription('Bitmemiş maçının sonucunu bildirir; rakibin onaylayınca ELO güncellenir')
      .addStringOption((option) =>
        option
          .setName('skor')
          .setDescription(
            'Önce senin takımın, sonra rakip: ör. 3-1 (kazandın) veya 1-3 (kaybettin)',
          )
          .setRequired(true)
          .setMinLength(3)
          .setMaxLength(7),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('iptal')
      .setDescription(
        'Bitmemiş maçının iptalini ister; rakip takım da onaylarsa iptal (ELO değişmez)',
      ),
  );

/**
 * @param {string} key reportKey
 * @returns {ActionRowBuilder<ButtonBuilder>}
 */
export function reportButtons(key) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`mac:onayla:${key}`)
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJI.success)
      .setLabel('Onayla'),
    new ButtonBuilder()
      .setCustomId(`mac:itiraz:${key}`)
      .setStyle(ButtonStyle.Danger)
      .setEmoji(EMOJI.warning)
      .setLabel('İtiraz et'),
  );
}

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
  if (interaction.options.getSubcommand(false) === 'iptal') {
    await cancel(interaction, ctx);
    return;
  }
  const { own, opponent } = parseScore(interaction.options.getString('skor', true));
  const outcome = ctx.ranked.report({
    guildId: interaction.guildId,
    discordId: interaction.user.id,
    own,
    opponent,
  });
  const { match } = outcome;
  if (outcome.kind === 'completed') {
    ctx.lobbies?.matchEnded(interaction.guildId, match.id);
    await interaction.reply({
      ...mentionPayload(match.players.map((p) => p.discordId)),
      embeds: [rankedCompletedEmbed(match, outcome.results)],
    });
    return;
  }
  const opponents = match.players
    .filter((p) => p.team !== match.reportedTeam)
    .map((p) => p.discordId);
  await interaction.reply({
    ...mentionPayload(opponents),
    embeds: [rankedReportedEmbed(match)],
    components: [reportButtons(outcome.key)],
  });
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function cancel(interaction, ctx) {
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

  /**
   * ✅ Onayla: rakip takımdan biri. Sonuç kesinleşir, ELO güncellenir, butonlar kalkar.
   * @param {import('discord.js').ButtonInteraction} interaction
   * @param {import('../lib/commandLoader.js').CommandContext} ctx
   * @param {string | null} key
   */
  async onayla(interaction, ctx, key) {
    requireGuild(interaction);
    const { match, results } = ctx.ranked.confirm({
      guildId: interaction.guildId,
      key,
      discordId: interaction.user.id,
    });
    ctx.lobbies?.matchEnded(interaction.guildId, match.id);
    await interaction.update({
      content: '',
      embeds: [rankedCompletedEmbed(match, results)],
      components: [],
      allowedMentions: { parse: [] },
    });
  },

  /**
   * ⚠️ İtiraz et: rakip takımdan biri. Bildirim sıfırlanır; maç sürer.
   * @param {import('discord.js').ButtonInteraction} interaction
   * @param {import('../lib/commandLoader.js').CommandContext} ctx
   * @param {string | null} key
   */
  async itiraz(interaction, ctx, key) {
    requireGuild(interaction);
    const { match } = ctx.ranked.dispute({
      guildId: interaction.guildId,
      key,
      discordId: interaction.user.id,
    });
    await interaction.update({
      ...mentionPayload(match.players.map((p) => p.discordId)),
      embeds: [rankedDisputedEmbed(match, interaction.user.id)],
      components: [],
    });
  },
};
