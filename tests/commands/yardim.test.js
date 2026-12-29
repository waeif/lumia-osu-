import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execute } from '../../src/commands/yardim.js';
import { loadCommands } from '../../src/lib/commandLoader.js';
import { createTestDb, GUILD_A } from '../helpers/db.js';
import { linkedPlayer } from '../helpers/fixtures.js';

let t, player;
beforeEach(() => {
  t = createTestDb();
  player = linkedPlayer(t, 1);
});
afterEach(() => t.close());

async function run({ userId = player.discordId, permissions = '0', enabledFeatures = [] } = {}) {
  const reply = vi.fn();
  const commands = await loadCommands(undefined, { enabledFeatures });
  await execute(
    { user: { id: userId }, guildId: GUILD_A, member: { permissions }, reply },
    { repos: t.repos, commands },
  );
  const payload = reply.mock.calls[0][0];
  expect(payload.flags).toBe(MessageFlags.Ephemeral);
  expect(payload.allowedMentions).toEqual({ parse: [] });
  return payload.embeds[0].data;
}

describe('/yardim', () => {
  it('oyuncuya kendi komutlarını ve lobide ne yazacağını gösterir; yönetim komutları yok', async () => {
    const embed = await run();
    for (const usage of ['/hesap bagla', '/eslestir', '/kuyruk ayril', '/mac iptal', '/yardim']) {
      expect(embed.description).toContain(`\`${usage}\``);
    }
    expect(embed.description).not.toMatch(/\/ping|\/turnuva|\/havuz|\/ayarlar|İlk adım/);
    expect(embed.fields[0].value).toContain('`NM1`');
  });

  it('sunucu yöneticisi yönetim komutlarını da görür', async () => {
    const embed = await run({ permissions: String(PermissionFlagsBits.ManageGuild) });
    expect(embed.description).toContain('`/havuz ekle`');
    expect(embed.description).toContain('`/ayarlar eslestirme-kanali`');
  });

  it('hesabı bağlı olmayana ilk adımı söyler', async () => {
    const embed = await run({ userId: '999999999999999999' });
    expect(embed.description).toMatch(/^⚠️ \*\*İlk adım:.*`\/hesap bagla`/);
  });

  it('turnuva açıkken onun komutları da listelenir (Discord sınırı aşılmaz)', async () => {
    const embed = await run({
      permissions: String(PermissionFlagsBits.ManageGuild),
      enabledFeatures: ['turnuva'],
    });
    expect(embed.description).toContain('`/turnuva katil`');
    expect(embed.description.length).toBeLessThan(4096);
    expect(embed.description).not.toMatch(/…$/);
  });
});
