/**
 * /siralama [mod] [sayfa] — sunucunun mod bazlı ELO sıralaması (kanala, herkes görür).
 * Yalnızca bu sunucudaki eşleştirme maçları sayılır; sorgu `(guild_id, mode, elo)` indeksiyle.
 */
import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { MODE_BADGES } from '../lib/constants.js';
import { pageButtons, parsePageId } from '../lib/pageButtons.js';
import { requireGuild } from '../lib/permissions.js';
import { leaderboardEmbed, pageCount } from '../lib/rankedEmbeds.js';

const NO_MENTIONS = Object.freeze({ parse: [] });

/** @param {string} mode @param {number} page */
export const pageButtonId = (mode, page) => `siralama:sayfa:${mode}-${page}`;

export const data = new SlashCommandBuilder()
  .setName('siralama')
  .setDescription('Sunucunun ELO sıralamasını gösterir')
  .setContexts(InteractionContextType.Guild)
  .addStringOption((option) =>
    option
      .setName('mod')
      .setDescription('Hangi modun sıralaması (boş: 1v1)')
      .addChoices(
        { name: MODE_BADGES['1v1'], value: '1v1' },
        { name: MODE_BADGES['2v2'], value: '2v2' },
      ),
  )
  .addIntegerOption((option) =>
    option
      .setName('sayfa')
      .setDescription('Sayfa numarası (10 oyuncu)')
      .setMinValue(1)
      .setMaxValue(1000),
  );

/**
 * Sıralama mesajı: embed + sayfa butonları. Sayfa sınır dışındaysa son sayfa gösterilir.
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {{ guildId: string, viewerId: string, mode: '1v1' | '2v2', page: number }} input
 */
export function buildLeaderboard(ctx, { guildId, viewerId, mode, page }) {
  let result = ctx.repos.ratings.leaderboardPage(guildId, mode, { page });
  const last = pageCount(result);
  if (result.page > last) result = ctx.repos.ratings.leaderboardPage(guildId, mode, { page: last });
  const viewerPlayer = ctx.repos.players.findByDiscordId(viewerId);
  const viewer =
    viewerPlayer && viewerPlayer.osuUserId !== null
      ? ctx.repos.ratings.getOrDefault(guildId, viewerPlayer.id, mode)
      : null;
  return {
    embeds: [leaderboardEmbed({ mode, page: result, viewer })],
    components:
      result.total > result.pageSize
        ? [pageButtons((p) => pageButtonId(mode, p), result.page, pageCount(result))]
        : [],
    allowedMentions: NO_MENTIONS,
  };
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  requireGuild(interaction);
  const mode = interaction.options.getString('mod') === '2v2' ? '2v2' : '1v1';
  const page = interaction.options.getInteger('sayfa') ?? 1;
  await interaction.reply(
    buildLeaderboard(ctx, {
      guildId: interaction.guildId,
      viewerId: interaction.user.id,
      mode,
      page,
    }),
  );
}

export const buttons = {
  /**
   * ◀️ / ▶️: herkes gezinebilir (bilgi herkese açık). "Sen" satırı basan kişiye göre yazılır,
   * bu yüzden kanaldaki mesaj değiştirilmez; sayfa basana gizli olarak gönderilir. Gizli sayfanın
   * kendi butonları o mesajı günceller.
   * @param {import('discord.js').ButtonInteraction} interaction
   * @param {import('../lib/commandLoader.js').CommandContext} ctx
   * @param {string | null} rawId
   */
  async sayfa(interaction, ctx, rawId) {
    requireGuild(interaction);
    const parsed = parsePageId(rawId, /^(1v1|2v2)$/);
    const payload = buildLeaderboard(ctx, {
      guildId: interaction.guildId,
      viewerId: interaction.user.id,
      mode: /** @type {'1v1' | '2v2'} */ (parsed?.key ?? '1v1'),
      page: parsed?.page ?? 1,
    });
    if (interaction.message?.flags?.has?.(MessageFlags.Ephemeral)) {
      await interaction.update(payload);
    } else {
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }
  },
};
