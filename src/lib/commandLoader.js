import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Varsayılan komut klasörü: src/commands */
export const COMMANDS_DIR = fileURLToPath(new URL('../commands/', import.meta.url));

/**
 * Her komuta `execute`'un ikinci parametresi olarak verilen ortak bağımlılıklar.
 * Komutlar veritabanına yalnızca `repos` üzerinden erişir (global bağlantı yoktur).
 * @typedef {object} CommandContext
 * @property {import('../db/index.js').Repositories} repos
 * @property {ReturnType<typeof import('../services/osuApi.js').createOsuApi>} osuApi
 * @property {ReturnType<typeof import('../services/accountService.js').createAccountService>} account
 * @property {ReturnType<typeof import('../services/profileService.js').createProfileService>} profiles
 * @property {ReturnType<typeof import('../services/settingsService.js').createSettingsService>} settings
 */

/**
 * Buton işleyicisi. customId biçimi `komut:eylem[:id]`; işleyici `buttons[eylem]` olarak bulunur.
 * customId'deki değere güvenilmez: işleyici yetkiyi ve kaydı her basışta yeniden kontrol eder.
 * @typedef {(interaction: import('discord.js').ButtonInteraction, ctx: CommandContext, id: string | null) => Promise<void>} ButtonHandler
 */

/**
 * @typedef {object} Command
 * @property {import('discord.js').SlashCommandBuilder} data Komutun Discord tanımı
 * @property {(interaction: import('discord.js').ChatInputCommandInteraction, ctx: CommandContext) => Promise<void>} execute
 * @property {Record<string, ButtonHandler>} [buttons] Bu komutun mesajlarındaki butonlar
 */

/**
 * Klasördeki her .js dosyasını bir slash komutu olarak yükler. Başlangıçta yalnızca bir kez çağrılır.
 * Her dosya `data` ve `execute` dışa aktarmalıdır; eksikse veya aynı adlı iki komut varsa
 * bot açılmadan hata verir.
 * @param {string} [dir]
 * @returns {Promise<Map<string, Command>>} komut adı → komut
 */
export async function loadCommands(dir = COMMANDS_DIR) {
  const files = (await readdir(dir)).filter((file) => file.endsWith('.js')).sort();
  const commands = new Map();

  for (const file of files) {
    const module = await import(pathToFileURL(path.join(dir, file)).href);
    const { data, execute, buttons } = module;

    if (typeof data?.name !== 'string' || typeof data.toJSON !== 'function') {
      throw new Error(`${file}: "data" (SlashCommandBuilder) dışa aktarılmalı.`);
    }
    if (typeof execute !== 'function') {
      throw new Error(`${file}: "execute" fonksiyonu dışa aktarılmalı.`);
    }
    if (
      buttons !== undefined &&
      (typeof buttons !== 'object' ||
        Object.values(buttons).some((handler) => typeof handler !== 'function'))
    ) {
      throw new Error(`${file}: "buttons" yalnızca fonksiyonlardan oluşan bir nesne olmalı.`);
    }
    if (commands.has(data.name)) {
      throw new Error(`${file}: "/${data.name}" adlı komut zaten başka bir dosyada var.`);
    }

    commands.set(data.name, buttons ? { data, execute, buttons } : { data, execute });
  }

  return commands;
}
