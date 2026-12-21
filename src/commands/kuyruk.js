/**
 * /kuyruk — eşleştirme kuyruğundaki durumun (Faz 7). Yanıtlar yalnızca kişiye görünür.
 * - `durum`: kuyruktaysan bekleme süresi, aralık, bekleyenler ve ❌ butonu; değilsen bitmemiş
 *   maçın (varsa) ve sunucudaki kuyruk sayıları.
 * - `ayril`: kendini kuyruktan çıkarır (başkasını çıkaramazsın).
 */
import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { requireGuild } from '../lib/permissions.js';
import { leftQueueEmbed, notQueuedEmbed, queueStatusEmbed } from '../lib/rankedEmbeds.js';
import { leaveButtonRow } from './eslestir.js';

const NO_MENTIONS = Object.freeze({ parse: [] });

export const data = new SlashCommandBuilder()
  .setName('kuyruk')
  .setDescription('Eşleştirme kuyruğundaki durumunu gösterir veya kuyruktan çıkarır')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub.setName('durum').setDescription('Kuyruktaki bekleme süreni, aralığını ve maçını gösterir'),
  )
  .addSubcommand((sub) => sub.setName('ayril').setDescription('Kuyruktan çıkarsın'));

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  requireGuild(interaction);
  const sub = interaction.options.getSubcommand();
  const reply = (payload) =>
    interaction.reply({ ...payload, flags: MessageFlags.Ephemeral, allowedMentions: NO_MENTIONS });

  if (sub === 'ayril') {
    // Hata (kuyrukta değil) UserError olarak ortak işleyiciye gider.
    const entry = ctx.queue.leave({ discordId: interaction.user.id });
    await reply({ embeds: [leftQueueEmbed(entry)] });
    return;
  }

  const status = ctx.queue.status({ discordId: interaction.user.id });
  if (status && status.entry.guildId === interaction.guildId) {
    await reply({ embeds: [queueStatusEmbed(status)], components: [leaveButtonRow()] });
    return;
  }
  const player = ctx.repos.players.findByDiscordId(interaction.user.id);
  const activeMatch = player
    ? ctx.repos.rankedMatches.findActiveOfPlayer(interaction.guildId, player.id)
    : undefined;
  const counts = ctx.queue.counts(interaction.guildId);
  const embed = notQueuedEmbed({ activeMatch, counts });
  if (status) {
    // Başka sunucunun kuyruğunda: hangi sunucu olduğu yazılmaz, yalnızca durum söylenir.
    embed.setDescription(
      'Başka bir sunucudaki kuyruktasın. Bu sunucuda sıraya girmek için önce `/kuyruk ayril` yaz.',
    );
  }
  await reply({ embeds: [embed] });
}
