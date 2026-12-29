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

  it('feature bildiren komutu özellik açık değilse yüklemez', async () => {
    const closed = await loadCommands(fixture('commands-feature'));
    expect([...closed.keys()]).toEqual(['acik']);
    const open = await loadCommands(fixture('commands-feature'), { enabledFeatures: ['turnuva'] });
    expect([...open.keys()]).toEqual(['acik', 'turnuvali']);
  });

  it('feature metin değilse reddeder', async () => {
    await expect(loadCommands(fixture('commands-bad-feature'))).rejects.toThrow('a.js: "feature"');
  });

  it('gerçek klasörde turnuva komutları varsayılan olarak kapalıdır', async () => {
    const closed = await loadCommands();
    for (const name of ['turnuva', 'eslesmeler', 'sonuc']) expect(closed.has(name)).toBe(false);
    const open = await loadCommands(undefined, { enabledFeatures: ['turnuva'] });
    for (const name of ['turnuva', 'eslesmeler', 'sonuc']) expect(open.has(name)).toBe(true);
  });

  it('açık komutların görünen metinlerinde kapalı komutlara yönlendirme yoktur', async () => {
    const { readFile } = await import('node:fs/promises');
    const closed = await loadCommands();
    for (const name of closed.keys()) {
      const source = await readFile(
        new URL(`../../src/commands/${name}.js`, import.meta.url),
        'utf8',
      );
      expect(source).not.toMatch(/`\/(turnuva|eslesmeler|sonuc)\b/);
    }
  });

  it('gerçek komut klasörünü yükler (/yardim var, /ping yok)', async () => {
    const commands = await loadCommands();
    expect(commands.has('yardim')).toBe(true);
    expect(commands.has('ping')).toBe(false);
    for (const command of commands.values()) {
      const json = command.data.toJSON();
      expect(json.description.length).toBeGreaterThan(0);
    }
  });
});
