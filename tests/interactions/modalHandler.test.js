import { MessageFlags } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { handleModal } from '../../src/interactions/modalHandler.js';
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
const commandsWith = (modals) => new Map([['turnuva', { data: {}, execute: vi.fn(), modals }]]);

describe('handleModal', () => {
  it('ilgili işleyiciyi ctx ve id ile çağırır', async () => {
    const handler = vi.fn().mockResolvedValue(undefined);
    const interaction = fakeInteraction('turnuva:olustur');
    await handleModal(interaction, commandsWith({ olustur: handler }), CTX, fakeLogger());
    expect(handler).toHaveBeenCalledWith(interaction, CTX, null);
  });

  it('bilinmeyen veya hatalı customId kullanıcıya bildirilir', async () => {
    for (const customId of ['turnuva:yok', 'baska:olustur', 'bozuk']) {
      const interaction = fakeInteraction(customId);
      const logger = fakeLogger();
      await handleModal(interaction, commandsWith({ olustur: vi.fn() }), CTX, logger);
      expect(interaction.reply).toHaveBeenCalledOnce();
      expect(interaction.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral);
      expect(logger.warn).toHaveBeenCalledOnce();
    }
  });

  it('modalı olmayan komutta da yanıt verir', async () => {
    const interaction = fakeInteraction('turnuva:olustur');
    await handleModal(
      interaction,
      new Map([['turnuva', { data: {}, execute: vi.fn() }]]),
      CTX,
      fakeLogger(),
    );
    expect(interaction.reply).toHaveBeenCalledOnce();
  });

  it('UserError metnini gösterir; diğer hatalarda genel mesaj ve günlük', async () => {
    const userErr = fakeInteraction('turnuva:olustur');
    await handleModal(
      userErr,
      commandsWith({
        olustur: async () => {
          throw new UserError('Kontenjan hatalı.', 'Ör. 16 yaz.');
        },
      }),
      CTX,
      fakeLogger(),
    );
    expect(userErr.reply.mock.calls[0][0].embeds[0].data.description).toContain(
      'Kontenjan hatalı.',
    );

    const crash = fakeInteraction('turnuva:olustur');
    const logger = fakeLogger();
    await handleModal(
      crash,
      commandsWith({
        olustur: async () => {
          throw new Error('SQLITE_BUSY /gizli/yol');
        },
      }),
      CTX,
      logger,
    );
    expect(logger.error).toHaveBeenCalledOnce();
    expect(crash.reply.mock.calls[0][0].embeds[0].data.description).not.toContain('SQLITE');
  });
});
