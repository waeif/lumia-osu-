import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadCommands } from '../../src/lib/commandLoader.js';

const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}/`, import.meta.url));

describe('loadCommands', () => {
  it('klasördeki .js dosyalarını yükler', async () => {
    const commands = await loadCommands(fixture('commands-ok'));
    expect([...commands.keys()]).toEqual(['a', 'b']);
  });

  it('execute eksikse dosya adıyla hata verir', async () => {
    await expect(loadCommands(fixture('commands-missing-execute'))).rejects.toThrow(
      'a.js: "execute"',
    );
  });

  it('buttons fonksiyonlardan oluşmuyorsa reddeder', async () => {
    await expect(loadCommands(fixture('commands-bad-buttons'))).rejects.toThrow('a.js: "buttons"');
  });

  it('modals fonksiyonlardan oluşmuyorsa reddeder', async () => {
    await expect(loadCommands(fixture('commands-bad-modals'))).rejects.toThrow('a.js: "modals"');
  });

  it('autocomplete fonksiyon değilse reddeder', async () => {
    await expect(loadCommands(fixture('commands-bad-autocomplete'))).rejects.toThrow(
      'a.js: "autocomplete"',
    );
  });

  it('aynı adlı iki komutu reddeder', async () => {
    await expect(loadCommands(fixture('commands-duplicate'))).rejects.toThrow('/ayni');
  });

  it('gerçek komut klasörünü yükler (/ping dahil)', async () => {
    const commands = await loadCommands();
    expect(commands.has('ping')).toBe(true);
    for (const command of commands.values()) {
      const json = command.data.toJSON();
      expect(json.description.length).toBeGreaterThan(0);
    }
  });
});
