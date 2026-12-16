import { MessageFlags } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { GENERIC_ERROR, handleCommand } from '../../src/interactions/commandHandler.js';
import { UserError } from '../../src/lib/errors.js';

function fakeInteraction(overrides = {}) {
  return {
    commandName: 'deneme',
    user: { id: '1' },
    guildId: '2',
    deferred: false,
    replied: false,
    reply: vi.fn().mockResolvedValue(undefined),
    editReply: vi.fn().mockResolvedValue(undefined),
    followUp: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function fakeLogger() {
  return { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
}

/** Testte gerçek veritabanı gerekmez; komutlara aynen iletildiği kontrol edilir. */
const CTX = Object.freeze({ repos: {} });

const commandsWith = (execute) => new Map([['deneme', { data: {}, execute }]]);

describe('handleCommand', () => {
  it('komutu ortak bağımlılıklarla (ctx) çalıştırır', async () => {
    const execute = vi.fn();
    const interaction = fakeInteraction();
    await handleCommand(interaction, commandsWith(execute), CTX, fakeLogger());
    expect(execute).toHaveBeenCalledWith(interaction, CTX);
    expect(interaction.reply).not.toHaveBeenCalled();
  });

  it('bilinen olmayan komutta yine de yanıt verir', async () => {
    const interaction = fakeInteraction({ commandName: 'yok' });
    await handleCommand(interaction, new Map(), CTX, fakeLogger());
    expect(interaction.reply).toHaveBeenCalledOnce();
  });

  it('beklenmeyen hatada çökmez, genel mesaj gösterir, ayrıntıyı günlüğe yazar', async () => {
    const interaction = fakeInteraction();
    const logger = fakeLogger();
    const execute = () => {
      throw new Error('SQLITE_ERROR: gizli iç ayrıntı');
    };

    await expect(
      handleCommand(interaction, commandsWith(execute), CTX, logger),
    ).resolves.toBeUndefined();

    const payload = interaction.reply.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.allowedMentions).toEqual({ parse: [] });
    const description = payload.embeds[0].data.description;
    expect(description).toContain(GENERIC_ERROR.what);
    expect(description).not.toContain('SQLITE');
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('UserError metnini kullanıcıya gösterir', async () => {
    const interaction = fakeInteraction();
    const execute = () => {
      throw new UserError('Turnuva bulunamadı.', 'Listeden seç.');
    };
    await handleCommand(interaction, commandsWith(execute), CTX, fakeLogger());
    const description = interaction.reply.mock.calls[0][0].embeds[0].data.description;
    expect(description).toBe('Turnuva bulunamadı.\n→ Listeden seç.');
  });

  it('defer edilmiş etkileşimde editReply kullanır', async () => {
    const interaction = fakeInteraction({ deferred: true });
    await handleCommand(
      interaction,
      commandsWith(() => Promise.reject(new Error('x'))),
      CTX,
      fakeLogger(),
    );
    expect(interaction.editReply).toHaveBeenCalledOnce();
    expect(interaction.reply).not.toHaveBeenCalled();
  });

  it('zaten yanıtlanmış etkileşimde followUp kullanır', async () => {
    const interaction = fakeInteraction({ replied: true });
    await handleCommand(
      interaction,
      commandsWith(() => Promise.reject(new Error('x'))),
      CTX,
      fakeLogger(),
    );
    expect(interaction.followUp).toHaveBeenCalledOnce();
  });

  it('hata yanıtı da gönderilemezse yine çökmez', async () => {
    const interaction = fakeInteraction({
      reply: vi.fn().mockRejectedValue(new Error('Unknown interaction')),
    });
    const logger = fakeLogger();
    await expect(
      handleCommand(
        interaction,
        commandsWith(() => Promise.reject(new Error('x'))),
        CTX,
        logger,
      ),
    ).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledTimes(2);
  });
});
