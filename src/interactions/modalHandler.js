import { errorEmbed } from '../lib/embeds.js';
import { logger as defaultLogger } from '../lib/logger.js';
import { parseCustomId } from './buttonHandler.js';
import { reportError, sendError } from './commandHandler.js';

/**
 * Modal gönderilince ilgili komutun `modals[eylem]` işleyicisini çalıştırır.
 * customId biçimi butonlarla aynıdır: `komut:eylem[:id]` (ör. `turnuva:olustur`).
 * Komutlarla aynı hata kuralları: bot çökmez, kullanıcı her durumda yanıt alır.
 * Modal açılırken yapılan yetki kontrolüne güvenilmez; işleyici yetkiyi yeniden kontrol eder.
 * @param {import('discord.js').ModalSubmitInteraction} interaction
 * @param {Map<string, import('../lib/commandLoader.js').Command>} commands
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {import('pino').Logger} [logger]
 */
export async function handleModal(interaction, commands, ctx, logger = defaultLogger) {
  const context = {
    modal: interaction.customId,
    userId: interaction.user?.id,
    guildId: interaction.guildId,
  };

  const parsed = parseCustomId(interaction.customId);
  const handler = parsed && commands.get(parsed.area)?.modals?.[parsed.action];
  if (!handler) {
    logger.warn(context, 'Bilinmeyen modal');
    await sendError(
      interaction,
      errorEmbed('Bu form artık kullanılmıyor.', 'İlgili komutu tekrar çalıştır.'),
      logger,
    );
    return;
  }

  try {
    await handler(interaction, ctx, parsed.id);
  } catch (error) {
    await reportError(interaction, error, context, logger);
  }
}
