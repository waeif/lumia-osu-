/**
 * /profil [kullanici] — osu! bilgileri + bu sunucudaki ELO ve galibiyet/mağlubiyet.
 * Profil herkese açık bilgidir, kanala gönderilir; hatalar yalnızca kullanıcıya görünür.
 */
import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { profileEmbed } from '../lib/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('profil')
  .setDescription('osu! bilgilerini, sunucu ELO puanını ve maç sonuçlarını gösterir')
  // ELO sunucu bazlıdır: komut yalnızca sunucularda kullanılabilir.
  .setContexts(InteractionContextType.Guild)
  .addUserOption((option) =>
    option
      .setName('kullanici')
      .setDescription('Profili gösterilecek üye (boş bırakırsan kendi profilin)'),
  );

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  const target = interaction.options.getUser('kullanici') ?? interaction.user;

  // Önce veritabanı kontrolü (hızlı): hesap bağlı değilse hata gizli yanıt olarak gider.
  // osu!'dan yenileme gerekirse ancak o zaman herkese açık "Lumia düşünüyor…" gösterilir.
  const view = await ctx.profiles.getProfile({
    discordId: target.id,
    guildId: interaction.guildId,
    isSelf: target.id === interaction.user.id,
    beforeFetch: () => interaction.deferReply(),
  });

  const payload = { embeds: [profileEmbed(view)], allowedMentions: { parse: [] } };
  if (interaction.deferred) {
    await interaction.editReply(payload);
  } else {
    await interaction.reply(payload);
  }
}
