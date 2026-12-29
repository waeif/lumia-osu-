import { describe, expect, it, vi } from 'vitest';
import { handleCommand } from '../../src/interactions/commandHandler.js';
import { loadCommands } from '../../src/lib/commandLoader.js';
import {
  COMMAND_COOLDOWNS_MS,
  DEFAULT_COOLDOWN_MS,
  cooldownKey,
  createCooldowns,
} from '../../src/lib/cooldown.js';
import { UserError } from '../../src/lib/errors.js';

describe('createCooldowns', () => {
  it('süre dolana kadar reddeder, reddedilen deneme süreyi uzatmaz', () => {
    let at = 1000;
    const cooldowns = createCooldowns({ now: () => at });
    cooldowns.consume('a', 'eslestir');
    at += COMMAND_COOLDOWNS_MS.eslestir - 1;
    expect(() => cooldowns.consume('a', 'eslestir')).toThrow(UserError);
    at += 1;
    expect(() => cooldowns.consume('a', 'eslestir')).not.toThrow();
  });

  it('mesaj komutu ve kalan saniyeyi (yukarı yuvarlanmış) söyler', () => {
    let at = 0;
    const cooldowns = createCooldowns({ now: () => at });
    cooldowns.consume('a', 'mac iptal');
    at = 10_500;
    try {
      cooldowns.consume('a', 'mac iptal');
      expect.unreachable();
    } catch (error) {
      expect(error.what).toContain('/mac iptal');
      expect(error.next).toBe('20 saniye sonra tekrar dene.');
    }
  });

  it('kişiler ve komutlar birbirini etkilemez; tabloda olmayan komut varsayılan süreyi alır', () => {
    let at = 0;
    const cooldowns = createCooldowns({ now: () => at });
    cooldowns.consume('a', 'yardim');
    cooldowns.consume('b', 'yardim');
    cooldowns.consume('a', 'gecmis');
    expect(() => cooldowns.consume('a', 'yardim')).toThrow(UserError);
    at = DEFAULT_COOLDOWN_MS;
    expect(() => cooldowns.consume('a', 'yardim')).not.toThrow();
  });

  it('süresi dolan kayıtlar silinir (bellek büyümez)', () => {
    let at = 0;
    const cooldowns = createCooldowns({ now: () => at });
    for (let i = 0; i < 1000; i++) cooldowns.consume(String(i), 'yardim');
    at = DEFAULT_COOLDOWN_MS;
    cooldowns.consume('son', 'yardim');
    expect(cooldowns.size).toBe(1);
  });

  it('tablodaki her anahtar gerçek bir komut (yazım hatası sessizce kaçmasın)', async () => {
    const commands = await loadCommands(undefined, { enabledFeatures: ['turnuva'] });
    const keys = [...commands.values()].flatMap((c) => {
      const { name, options = [] } = c.data.toJSON();
      const subs = options.filter((o) => o.type === 1);
      return subs.length > 0 ? subs.map((s) => `${name} ${s.name}`) : [name];
    });
    expect(keys).toEqual(expect.arrayContaining(Object.keys(COMMAND_COOLDOWNS_MS)));
  });
});

describe('handleCommand bekleme süresi', () => {
  it('alt komutlar ayrı sayılır; bekleme sırasında komut çalışmaz, gizli yanıt verilir', async () => {
    const execute = vi.fn();
    const commands = new Map([['hesap', { data: {}, execute }]]);
    const ctx = { cooldowns: createCooldowns({ now: () => 0 }) };
    const run = async (sub) => {
      const interaction = {
        commandName: 'hesap',
        user: { id: '1' },
        options: { getSubcommand: () => sub },
        reply: vi.fn(async () => {}),
      };
      await handleCommand(interaction, commands, ctx, { error: vi.fn(), warn: vi.fn() });
      return interaction;
    };
    expect(cooldownKey((await run('bagla')) ?? {})).toBe('hesap bagla');
    await run('kaldir');
    expect(execute).toHaveBeenCalledTimes(2);
    const blocked = await run('bagla');
    expect(execute).toHaveBeenCalledTimes(2);
    expect(blocked.reply.mock.calls[0][0].embeds[0].data.description).toContain('15 saniye');
  });
});
