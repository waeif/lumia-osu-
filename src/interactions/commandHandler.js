import { MessageFlags } from 'discord.js';
import { cooldownKey } from '../lib/cooldown.js';
import { errorEmbed } from '../lib/embeds.js';
import { UserError } from '../lib/errors.js';
import { logger as defaultLogger } from '../lib/logger.js';

/** Beklenmeyen hatalarda kullanıcıya gösterilen genel mesaj (iç ayrıntı içermez). */
export const GENERIC_ERROR = Object.freeze({
  what: 'Bir şeyler ters gitti.',
  next: 'Biraz sonra tekrar dene. Sorun sürerse sunucu yöneticisine haber ver.',
});

/**
 * Slash komutunu çalıştırır. Hiçbir hata botu çökertmez ve kullanıcı her durumda bir yanıt alır:
 * - UserError → metni olduğu gibi gösterilir.
 * - Diğer hatalar → ayrıntı günlüğe, kullanıcıya yalnızca genel mesaj.
 * Komut çalışmadan önce kişinin bekleme süresi kontrol edilir (`lib/cooldown.js`).
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {Map<string, import('../lib/commandLoader.js').Command>} commands
 * @param {import('../lib/commandLoader.js').CommandContext} ctx Komutlara verilen ortak bağımlılıklar (ör. repos)
 * @param {import('pino').Logger} [logger]
 */
export async function handleCommand(interaction, commands, ctx, logger = defaultLogger) {
  const context = {
    command: interaction.commandName,
    userId: interaction.user?.id,
    guildId: interaction.guildId,
  };

  const command = commands.get(interaction.commandName);
  if (!command) {
    logger.warn(context, 'Bilinmeyen komut');
    await sendError(
      interaction,
      errorEmbed('Bu komut artık kullanılmıyor.', 'Komut listesini görmek için `/` yaz.'),
      logger,
    );
    return;
  }

  try {
    ctx.cooldowns?.consume(interaction.user.id, cooldownKey(interaction));
    await command.execute(interaction, ctx);
  } catch (error) {
    await reportError(interaction, error, context, logger);
  }
}

/**
 * Komut veya buton işleyicisinden çıkan hatayı kullanıcıya bildirir:
 * UserError metni olduğu gibi; diğerleri günlüğe yazılır, kullanıcı genel mesaj görür.
 * @param {import('discord.js').RepliableInteraction} interaction
 * @param {unknown} error
 * @param {Record<string, unknown>} context Günlük için (komut, kullanıcı, sunucu)
 * @param {import('pino').Logger} logger
 */
export async function reportError(interaction, error, context, logger) {
  if (error instanceof UserError) {
    await sendError(interaction, errorEmbed(error.what, error.next), logger);
    return;
  }
  logger.error({ ...context, err: error }, 'Komut çalışırken hata oluştu');
  await sendError(interaction, errorEmbed(GENERIC_ERROR.what, GENERIC_ERROR.next), logger);
}

/**
 * Hata embed'ini etkileşimin durumuna uygun yolla gönderir.
 * @param {import('discord.js').RepliableInteraction} interaction
 * @param {import('discord.js').EmbedBuilder} embed
 * @param {import('pino').Logger} logger
 */
export async function sendError(interaction, embed, logger) {
  const allowedMentions = { parse: [] };
  try {
    if (interaction.deferred && !interaction.replied) {
      // "Lumia düşünüyor…" mesajını hata ile değiştir (gizliliği defer'dan gelir).
      await interaction.editReply({ embeds: [embed], allowedMentions });
    } else if (interaction.replied) {
      await interaction.followUp({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
        allowedMentions,
      });
    } else {
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions });
    }
  } catch (replyError) {
    // Ör. etkileşimin süresi dolmuş olabilir; yapılacak başka bir şey yok, yalnızca günlüğe yaz.
    logger.error(
      { err: replyError, command: interaction.commandName ?? interaction.customId },
      'Hata yanıtı gönderilemedi',
    );
  }
}
