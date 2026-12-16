/**
 * Slash komutlarını Discord'a kaydeder. Bot her açıldığında değil, yalnızca komut eklendiğinde
 * veya değiştiğinde elle çalıştırılır.
 *
 *   npm run deploy-commands          → yalnızca test sunucusuna (DISCORD_GUILD_ID), anında görünür
 *   npm run deploy-commands:global   → tüm sunuculara (yayın), görünmesi biraz sürebilir
 */
import { REST, Routes } from 'discord.js';
import { ConfigError, loadConfig } from './config.js';
import { loadCommands } from './lib/commandLoader.js';
import { logger } from './lib/logger.js';

const isGlobal = process.argv.includes('--global');

try {
  const config = loadConfig();
  if (!isGlobal && !config.discordGuildId) {
    throw new ConfigError([
      'DISCORD_GUILD_ID eksik: test sunucusuna kayıt için gerekli (yayın için --global kullan).',
    ]);
  }

  const commands = await loadCommands();
  const body = [...commands.values()].map((command) => command.data.toJSON());
  const route = isGlobal
    ? Routes.applicationCommands(config.discordClientId)
    : Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId);

  const rest = new REST().setToken(config.discordToken);
  await rest.put(route, { body });

  logger.info(
    { count: body.length, names: body.map((c) => c.name), scope: isGlobal ? 'global' : 'guild' },
    'Slash komutları kaydedildi',
  );
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else {
    logger.error({ err: error }, 'Slash komutları kaydedilemedi');
  }
  process.exitCode = 1;
}
