import { errorEmbed } from '../lib/embeds.js';
import { logger as defaultLogger } from '../lib/logger.js';
import { reportError, sendError } from './commandHandler.js';

/**
 * customId'yi parçalar: `komut:eylem[:id]` (ör. `hesap:dogrula`, `turnuva:katil:42`).
 * @param {string} customId
 * @returns {{ area: string, action: string, id: string | null } | null} Biçim hatalıysa null
 */
export function parseCustomId(customId) {
  const match = /^([a-z]+):([a-z-]+)(?::([A-Za-z0-9-]{1,32}))?$/.exec(customId ?? '');
  if (!match) return null;
  return { area: match[1], action: match[2], id: match[3] ?? null };
}

/**
 * Butona basılınca ilgili komutun `buttons[eylem]` işleyicisini çalıştırır.
 * Komutlarla aynı hata kuralları: bot çökmez, kullanıcı her durumda yanıt alır.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {Map<string, import('../lib/commandLoader.js').Command>} commands
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {import('pino').Logger} [logger]
 */
export async function handleButton(interaction, commands, ctx, logger = defaultLogger) {
  const context = {
    button: interaction.customId,
    userId: interaction.user?.id,
    guildId: interaction.guildId,
  };

  const parsed = parseCustomId(interaction.customId);
  const handler = parsed && commands.get(parsed.area)?.buttons?.[parsed.action];
  if (!handler) {
    logger.warn(context, 'Bilinmeyen buton');
    await sendError(
      interaction,
      errorEmbed('Bu buton artık kullanılmıyor.', 'İlgili komutu tekrar çalıştır.'),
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
