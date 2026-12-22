import { logger as defaultLogger } from '../lib/logger.js';

/** Discord otomatik tamamlamada en fazla 25 seçenek ve seçenek adı başına 100 karakter kabul eder. */
export const AUTOCOMPLETE_LIMITS = Object.freeze({ choices: 25, nameLength: 100 });

/**
 * Otomatik tamamlama isteğini ilgili komutun `autocomplete` fonksiyonuna iletir.
 * Hata olursa (veya komutun öneri fonksiyonu yoksa) boş liste döner: Discord'da "seçenek yok"
 * görünür, bot çökmez. Seçenekler Discord sınırlarına göre kırpılır.
 * Önerilen değerler yalnızca kolaylıktır: komut seçilen değeri yine doğrular.
 * @param {import('discord.js').AutocompleteInteraction} interaction
 * @param {Map<string, import('../lib/commandLoader.js').Command>} commands
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {import('pino').Logger} [logger]
 */
export async function handleAutocomplete(interaction, commands, ctx, logger = defaultLogger) {
  const command = commands.get(interaction.commandName);
  let choices = [];
  try {
    choices = (await command?.autocomplete?.(interaction, ctx)) ?? [];
  } catch (error) {
    logger.error(
      { err: error, command: interaction.commandName, guildId: interaction.guildId },
      'Otomatik tamamlama hatası',
    );
  }

  const safe = choices.slice(0, AUTOCOMPLETE_LIMITS.choices).map(({ name, value }) => ({
    name:
      name.length > AUTOCOMPLETE_LIMITS.nameLength
        ? `${name.slice(0, AUTOCOMPLETE_LIMITS.nameLength - 1)}…`
        : name,
    value,
  }));
  try {
    await interaction.respond(safe);
  } catch (error) {
    // Ör. kullanıcı yazmaya devam etti ve istek zaman aşımına uğradı; yapılacak bir şey yok.
    logger.warn({ err: error, command: interaction.commandName }, 'Öneriler gönderilemedi');
  }
}
