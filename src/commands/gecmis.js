/**
 * /gecmis [kullanici] — eşleştirme maçı geçmişi (yalnızca isteyen görür): skor, rakip, mod,
 * puan değişimi. Yalnızca bu sunucudaki maçlar; sayfalı (10).
 */
import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { UserError } from '../lib/errors.js';
import { pageButtons, parsePageId } from '../lib/pageButtons.js';
import { requireGuild } from '../lib/permissions.js';
import { historyEmbed, pageCount } from '../lib/rankedEmbeds.js';

const NO_MENTIONS = Object.freeze({ parse: [] });

/** @param {number} playerId @param {number} page */
export const pageButtonId = (playerId, page) => `gecmis:sayfa:${playerId}-${page}`;

export const data = new SlashCommandBuilder()
  .setName('gecmis')
  .setDescription('Eşleştirme maçı geçmişini gösterir (skor, rakip, ELO değişimi)')
  .setContexts(InteractionContextType.Guild)
  .addUserOption((option) =>
    option.setName('kullanici').setDescription('Geçmişi gösterilecek üye (boş: kendin)'),
  );

/**
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {{ guildId: string, player: import('../db/repositories/playerRepository.js').Player, page: number }} input
 */
export function buildHistory(ctx, { guildId, player, page }) {
  let result = ctx.repos.rankedMatches.historyPage(guildId, player.id, null, { page });
  const last = pageCount(result);
  if (result.page > last) {
    result = ctx.repos.rankedMatches.historyPage(guildId, player.id, null, { page: last });
  }
  return {
    embeds: [historyEmbed({ player, page: result })],
    components:
      result.total > result.pageSize
        ? [pageButtons((p) => pageButtonId(player.id, p), result.page, pageCount(result))]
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
  const target = interaction.options.getUser('kullanici') ?? interaction.user;
  const isSelf = target.id === interaction.user.id;
  const player = ctx.repos.players.findByDiscordId(target.id);
  if (!player || player.osuUserId === null) {
    throw isSelf
      ? new UserError(
          'Henüz bağlı bir osu! hesabın yok.',
          'İlk adım: `/hesap bagla` ile osu! hesabını bağla.',
        )
      : new UserError(
          'Bu kullanıcı henüz osu! hesabını bağlamamış.',
          'Hesabını bağlaması için `/hesap bagla` komutunu kullanmasını iste.',
        );
  }
  await interaction.reply({
    ...buildHistory(ctx, { guildId: interaction.guildId, player, page: 1 }),
    flags: MessageFlags.Ephemeral,
  });
}

export const buttons = {
  /**
   * ◀️ / ▶️ (gizli mesajda): geçmiş herkese açık bilgi olduğu için oyuncu kimliği butondan
   * okunur, ama oyuncu ve sayfa veritabanından yeniden okunur; yalnızca bu sunucunun maçları.
   * @param {import('discord.js').ButtonInteraction} interaction
   * @param {import('../lib/commandLoader.js').CommandContext} ctx
   * @param {string | null} rawId
   */
  async sayfa(interaction, ctx, rawId) {
    requireGuild(interaction);
    const parsed = parsePageId(rawId, /^\d{1,12}$/);
    const player = parsed ? ctx.repos.players.findById(Number(parsed.key)) : undefined;
    if (!player) {
      throw new UserError('Bu sayfa artık açılamıyor.', '`/gecmis` komutunu tekrar çalıştır.');
    }
    await interaction.update(
      buildHistory(ctx, { guildId: interaction.guildId, player, page: parsed.page }),
    );
  },
};
