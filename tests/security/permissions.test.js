/**
 * Yetki matrisi denetimi (docs/yetki-matrisi.md): tüm komutlar gerçek dosyalardan yüklenir.
 * Yeni bir yönetim komutu eklenip yetki kontrolü unutulursa bu test kendiliğinden kırılır.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { handleAutocomplete } from '../../src/interactions/autocompleteHandler.js';
import { handleButton } from '../../src/interactions/buttonHandler.js';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { loadCommands } from '../../src/lib/commandLoader.js';
import { GUILD_A } from '../helpers/db.js';

const matrix = readFileSync(new URL('../../docs/yetki-matrisi.md', import.meta.url), 'utf8');
const quiet = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });

/** Yetki reddedilmeden veritabanına/servise dokunulursa test başarısız olur. */
const forbiddenCtx = new Proxy(
  {},
  {
    get(_, key) {
      if (key === 'cooldowns') return undefined;
      throw new Error(`yetkisiz kullanıcı ctx.${String(key)} alanına ulaştı`);
    },
  },
);

/** @type {Map<string, import('../../src/lib/commandLoader.js').Command>} */
let commands;
let admin;
const subsOf = (json) => (json.options ?? []).filter((o) => o.type === 1).map((o) => o.name);
beforeAll(async () => {
  commands = await loadCommands(undefined, { enabledFeatures: ['turnuva'] });
  admin = [...commands.values()].filter((c) => c.data.toJSON().default_member_permissions);
});

function outsider(extra) {
  const interaction = {
    user: { id: '300000000000000009' },
    guildId: GUILD_A,
    member: { permissions: '0' },
    message: { createdTimestamp: Date.now() },
    reply: vi.fn(async () => {}),
    update: vi.fn(async () => {}),
    deferReply: vi.fn(async () => {}),
    respond: vi.fn(async () => {}),
    ...extra,
  };
  return interaction;
}

describe('yönetim komutları yetkisiz kullanıcıya kapalı', () => {
  it('yönetim komutları: /ayarlar ve /havuz', () => {
    expect(admin.map((c) => c.data.name).sort()).toEqual(['ayarlar', 'havuz']);
  });

  it('her alt komut sunucu tarafında reddeder, hiçbir servise ulaşmaz', async () => {
    let checked = 0;
    for (const command of admin) {
      for (const sub of subsOf(command.data.toJSON())) {
        const logger = quiet();
        const interaction = outsider({
          commandName: command.data.name,
          options: { getSubcommand: () => sub },
        });
        await handleCommand(interaction, commands, forbiddenCtx, logger);
        expect(logger.error, `/${command.data.name} ${sub}`).not.toHaveBeenCalled();
        expect(interaction.reply.mock.calls[0][0].embeds[0].data.description).toContain(
          'Sunucuyu Yönet',
        );
        checked += 1;
      }
    }
    expect(checked).toBe(5);
  });

  it('her yönetim butonu basılınca yetkiyi yeniden kontrol eder', async () => {
    let checked = 0;
    for (const command of admin) {
      for (const action of Object.keys(command.buttons ?? {})) {
        const logger = quiet();
        const interaction = outsider({ customId: `${command.data.name}:${action}:1-a` });
        await handleButton(interaction, commands, forbiddenCtx, logger);
        expect(logger.error, action).not.toHaveBeenCalled();
        expect(interaction.update).not.toHaveBeenCalled();
        expect(interaction.reply.mock.calls[0][0].embeds[0].data.description).toContain(
          'Sunucuyu Yönet',
        );
        checked += 1;
      }
    }
    expect(checked).toBe(3);
  });

  it('otomatik tamamlama yetkisiz kişiye kayıt adı sızdırmaz', async () => {
    for (const command of admin.filter((c) => c.autocomplete)) {
      const logger = quiet();
      const interaction = outsider({
        commandName: command.data.name,
        options: { getFocused: () => '' },
      });
      await handleAutocomplete(interaction, commands, forbiddenCtx, logger);
      expect(logger.error).not.toHaveBeenCalled();
      expect(interaction.respond).toHaveBeenCalledWith([]);
    }
  });
});

describe('belge ile kod aynı', () => {
  it('her komut ve alt komut yetki matrisinde var', () => {
    for (const command of commands.values()) {
      const json = command.data.toJSON();
      const subs = subsOf(json);
      expect(matrix).toContain(`/${json.name}`);
      const rows = matrix.split('\n').filter((l) => l.startsWith('| `/') && l.includes(json.name));
      for (const sub of subs) {
        // `/kuyruk` ve `/havuz ekle·liste…` tek satırda toplanır.
        const listed = rows.some((r) => r.includes(sub) || r.includes(`\`/${json.name}\``));
        expect(listed, `/${json.name} ${sub}`).toBe(true);
      }
    }
  });
});
