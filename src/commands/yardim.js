/**
 * /yardim — kullanılabilen komutlar ve osu! lobisinde yazılanlar. Yanıt yalnızca kişiye görünür.
 * Liste yüklü komutlardan üretilir: yeni komut kendiliğinden eklenir, kapalı özellikler görünmez.
 * Yönetim komutları yalnızca "Sunucuyu Yönet" iznine sahip kişiye gösterilir (yalnızca görünüm;
 * yetki her komutta ayrıca kontrol edilir).
 */
import {
  ApplicationCommandOptionType,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import { helpEmbed } from '../lib/embeds.js';
import { isGuildAdmin, requireGuild } from '../lib/permissions.js';

export const data = new SlashCommandBuilder()
  .setName('yardim')
  .setDescription('Kullanabileceğin komutları ve maç lobisinde ne yazacağını gösterir')
  .setContexts(InteractionContextType.Guild);

/**
 * Komutun satırları: alt komut varsa her biri ayrı (`/hesap bagla`), yoksa komutun kendisi.
 * @param {import('../lib/commandLoader.js').Command} command
 * @returns {{ usage: string, description: string }[]}
 */
function linesOf(command) {
  const { name, description, options = [] } = command.data.toJSON();
  const subs = options.filter((o) => o.type === ApplicationCommandOptionType.Subcommand);
  if (subs.length === 0) return [{ usage: `/${name}`, description }];
  return subs.map((sub) => ({ usage: `/${name} ${sub.name}`, description: sub.description }));
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  requireGuild(interaction);
  const all = [...ctx.commands.values()];
  const isAdminCommand = (c) => Boolean(c.data.toJSON().default_member_permissions);
  const player = ctx.repos.players.findByDiscordId(interaction.user.id);
  await interaction.reply({
    embeds: [
      helpEmbed({
        playerCommands: all.filter((c) => !isAdminCommand(c)).flatMap(linesOf),
        adminCommands: isGuildAdmin(interaction.member)
          ? all.filter(isAdminCommand).flatMap(linesOf)
          : [],
        linked: Boolean(player && player.osuUserId !== null),
      }),
    ],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}
