import { MessageFlags } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { handleButton, parseCustomId } from '../../src/interactions/buttonHandler.js';
import { UserError } from '../../src/lib/errors.js';

function fakeInteraction(customId) {
  return {
    customId,
    user: { id: '1' },
    guildId: '2',
    deferred: false,
    replied: false,
    reply: vi.fn().mockResolvedValue(undefined),
    editReply: vi.fn().mockResolvedValue(undefined),
    followUp: vi.fn().mockResolvedValue(undefined),
  };
}
const fakeLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });
const CTX = Object.freeze({ repos: {} });
const commandsWith = (buttons) => new Map([['hesap', { data: {}, execute: vi.fn(), buttons }]]);

describe('parseCustomId', () => {
  it('komut, eylem ve isteğe bağlı id ayrıştırır', () => {
    expect(parseCustomId('hesap:dogrula')).toEqual({ area: 'hesap', action: 'dogrula', id: null });
    expect(parseCustomId('turnuva:kayit-kapat:42')).toEqual({
      area: 'turnuva',
      action: 'kayit-kapat',
      id: '42',
    });
  });

  it('hatalı biçimi reddeder', () => {
    for (const bad of ['', 'hesap', 'hesap:', 'Hesap:x', 'a:b:c:d', 'a:b:<@1>', undefined]) {
      expect(parseCustomId(bad)).toBeNull();
    }
  });
});

describe('handleButton', () => {
  it('ilgili işleyiciyi ctx ve id ile çağırır', async () => {
    const dogrula = vi.fn();
    const interaction = fakeInteraction('hesap:dogrula:7');
    await handleButton(interaction, commandsWith({ dogrula }), CTX, fakeLogger());
    expect(dogrula).toHaveBeenCalledWith(interaction, CTX, '7');
  });

  it('bilinmeyen butonda yine de gizli yanıt verir', async () => {
    const interaction = fakeInteraction('hesap:yok');
    await handleButton(interaction, commandsWith({}), CTX, fakeLogger());
    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.embeds[0].data.description).toContain('artık kullanılmıyor');
  });

  it('UserError metnini gösterir, beklenmeyen hatada genel mesaj verir', async () => {
    const userError = fakeInteraction('hesap:a');
    await handleButton(
      userError,
      commandsWith({ a: () => Promise.reject(new UserError('Ne oldu.', 'Ne yap.')) }),
      CTX,
      fakeLogger(),
    );
    expect(userError.reply.mock.calls[0][0].embeds[0].data.description).toBe('Ne oldu.\n→ Ne yap.');

    const crash = fakeInteraction('hesap:b');
    const logger = fakeLogger();
    await handleButton(
      crash,
      commandsWith({ b: () => Promise.reject(new Error('SQL gizli')) }),
      CTX,
      logger,
    );
    expect(crash.reply.mock.calls[0][0].embeds[0].data.description).not.toContain('SQL');
    expect(logger.error).toHaveBeenCalledOnce();
  });
});
