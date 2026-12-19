/**
 * /ayarlar — sunucu ayarları. Yalnızca "Sunucuyu Yönet" iznine sahip üyeler kullanabilir.
 *
 * `setDefaultMemberPermissions(ManageGuild)` komutu Discord'da yalnızca GİZLER (sunucu sahipleri
 * bunu Entegrasyonlar menüsünden değiştirebilir); asıl yetki kontrolü her çağrıda
 * `requireGuildAdmin` ile sunucu tarafında yapılır.
 * Tüm yanıtlar yalnızca komutu kullanan kişiye görünür (ephemeral).
 */
import {
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { successEmbed } from '../lib/embeds.js';
import { requireGuildAdmin } from '../lib/permissions.js';

const NO_MENTIONS = Object.freeze({ parse: [] });

export const data = new SlashCommandBuilder()
  .setName('ayarlar')
  .setDescription('Lumia sunucu ayarlarını yönetir (yalnızca sunucu yöneticileri)')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) =>
    sub
      .setName('organizator-rolu')
      .setDescription('Turnuva oluşturup yönetebilecek rolü belirler')
      .addRoleOption((option) =>
        option
          .setName('rol')
          .setDescription('Organizatör rolü (Sunucuyu Yönet izni olanlar her zaman organizatördür)')
          .setRequired(true),
      ),
  );

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  // Yetki her alt komuttan önce, sunucu tarafında.
  requireGuildAdmin(interaction);

  switch (interaction.options.getSubcommand()) {
    case 'organizator-rolu':
      return organizatorRolu(interaction, ctx);
    default:
      throw new Error(`Bilinmeyen alt komut: ${interaction.options.getSubcommand()}`);
  }
}

/**
 * Veritabanı işlemi hızlı olduğu için defer gerekmez.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function organizatorRolu(interaction, ctx) {
  const role = interaction.options.getRole('rol', true);
  const { roleId, previousRoleId } = ctx.settings.setOrganizerRole({
    guildId: interaction.guildId,
    actorId: interaction.user.id,
    role: { id: role.id, managed: Boolean(role.managed) },
  });

  const lines = [
    `Organizatör rolü artık <@&${roleId}>.`,
    'Bu roldeki üyeler turnuva oluşturabilir, kaydı kapatabilir, turnuvayı başlatabilir ve iptal edebilir.',
    '**Sunucuyu Yönet** iznine sahip üyeler her zaman organizatör sayılır.',
  ];
  if (previousRoleId && previousRoleId !== roleId) {
    lines.push('', `Önceki rol (<@&${previousRoleId}>) artık organizatör yetkisi vermiyor.`);
  }

  await interaction.reply({
    embeds: [successEmbed('Organizatör rolü ayarlandı', lines.join('\n'))],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
}
