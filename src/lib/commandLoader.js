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
 * @property {ReturnType<typeof import('../services/tournamentService.js').createTournamentService>} tournaments
 * @property {ReturnType<typeof import('../services/matchResultService.js').createMatchResultService>} results
 * @property {ReturnType<typeof import('../services/rankedMatchService.js').createRankedMatchService>} ranked
 * @property {ReturnType<typeof import('../services/queueService.js').createQueueService>} queue
 * @property {ReturnType<typeof import('../services/mapPoolService.js').createMapPoolService>} pools
 * @property {ReadonlyMap<string, Command>} commands Yüklü komutlar (`/yardim` listesi)
 * @property {ReturnType<typeof import('./cooldown.js').createCooldowns>} [cooldowns] Komut bekleme süreleri
 * @property {import('../services/lobbyManager.js').LobbyManager | null} [lobbies] osu! lobileri
 *   (IRC yapılandırılmamışsa null)
 */

/**
 * Buton işleyicisi. customId biçimi `komut:eylem[:id]`; işleyici `buttons[eylem]` olarak bulunur.
 * customId'deki değere güvenilmez: işleyici yetkiyi ve kaydı her basışta yeniden kontrol eder.
 * @typedef {(interaction: import('discord.js').ButtonInteraction, ctx: CommandContext, id: string | null) => Promise<void>} ButtonHandler
 */

/**
 * Modal işleyicisi. customId biçimi butonlarla aynı; işleyici `modals[eylem]` olarak bulunur.
 * Modal açılırken yapılan yetki kontrolüne güvenilmez: işleyici yetkiyi yeniden kontrol eder.
 * @typedef {(interaction: import('discord.js').ModalSubmitInteraction, ctx: CommandContext, id: string | null) => Promise<void>} ModalHandler
 */

/**
 * @typedef {object} Command
 * @property {import('discord.js').SlashCommandBuilder} data Komutun Discord tanımı
 * @property {(interaction: import('discord.js').ChatInputCommandInteraction, ctx: CommandContext) => Promise<void>} execute
 * @property {Record<string, ButtonHandler>} [buttons] Bu komutun mesajlarındaki butonlar
 * @property {Record<string, ModalHandler>} [modals] Bu komutun açtığı modal formlar
 * @property {(interaction: import('discord.js').AutocompleteInteraction, ctx: CommandContext) => Promise<{ name: string, value: string | number }[]> | { name: string, value: string | number }[]} [autocomplete]
 *   Otomatik tamamlama önerileri (Discord'a yanıtı handleAutocomplete verir)
 */

/**
 * Klasördeki her .js dosyasını bir slash komutu olarak yükler. Başlangıçta yalnızca bir kez çağrılır.
 * Her dosya `data` ve `execute` dışa aktarmalıdır; eksikse veya aynı adlı iki komut varsa
 * bot açılmadan hata verir.
 *
 * Bir dosya `feature` (ör. `'turnuva'`) dışa aktarırsa, o özellik `enabledFeatures` içinde
 * değilse komut **yüklenmez**: ne Discord'a kaydedilir (deploy-commands) ne çalıştırılır; eski
 * butonlarına basan kişi "artık kullanılmıyor" yanıtı alır. Kod ve testleri yerinde kalır.
 * @param {string} [dir]
 * @param {{ enabledFeatures?: readonly string[] }} [options]
 * @returns {Promise<Map<string, Command>>} komut adı → komut
 */
export async function loadCommands(dir = COMMANDS_DIR, { enabledFeatures = [] } = {}) {
  const files = (await readdir(dir)).filter((file) => file.endsWith('.js')).sort();
  const commands = new Map();

  for (const file of files) {
    const module = await import(pathToFileURL(path.join(dir, file)).href);
    const { data, execute, buttons, modals, autocomplete, feature } = module;

    if (feature !== undefined && (typeof feature !== 'string' || !/^[a-z]+$/.test(feature))) {
      throw new Error(`${file}: "feature" küçük harflerden oluşan bir metin olmalı.`);
    }
    if (feature !== undefined && !enabledFeatures.includes(feature)) continue;

    if (typeof data?.name !== 'string' || typeof data.toJSON !== 'function') {
      throw new Error(`${file}: "data" (SlashCommandBuilder) dışa aktarılmalı.`);
    }
    if (typeof execute !== 'function') {
      throw new Error(`${file}: "execute" fonksiyonu dışa aktarılmalı.`);
    }
    for (const [key, handlers] of Object.entries({ buttons, modals })) {
      if (
        handlers !== undefined &&
        (typeof handlers !== 'object' ||
          handlers === null ||
          Object.values(handlers).some((handler) => typeof handler !== 'function'))
      ) {
        throw new Error(`${file}: "${key}" yalnızca fonksiyonlardan oluşan bir nesne olmalı.`);
      }
    }
    if (autocomplete !== undefined && typeof autocomplete !== 'function') {
      throw new Error(`${file}: "autocomplete" bir fonksiyon olmalı.`);
    }
    if (commands.has(data.name)) {
      throw new Error(`${file}: "/${data.name}" adlı komut zaten başka bir dosyada var.`);
    }

    commands.set(data.name, {
      data,
      execute,
      ...(buttons && { buttons }),
      ...(modals && { modals }),
      ...(autocomplete && { autocomplete }),
    });
  }

  return commands;
}
