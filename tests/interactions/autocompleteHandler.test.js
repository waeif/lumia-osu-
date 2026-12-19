import { describe, expect, it, vi } from 'vitest';
import { handleAutocomplete } from '../../src/interactions/autocompleteHandler.js';

const fakeLogger = () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() });
const interaction = (commandName = 'turnuva') => ({
  commandName,
  guildId: '1',
  respond: vi.fn(async () => {}),
});
const commandsWith = (autocomplete) =>
  new Map([['turnuva', { data: {}, execute: vi.fn(), autocomplete }]]);

describe('handleAutocomplete', () => {
  it('önerileri iletir; en fazla 25 seçenek ve 100 karakterlik ad', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ name: 'x'.repeat(150), value: i }));
    const i = interaction();
    await handleAutocomplete(
      i,
      commandsWith(async () => many),
      {},
      fakeLogger(),
    );
    const sent = i.respond.mock.calls[0][0];
    expect(sent).toHaveLength(25);
    expect(sent[0].name).toHaveLength(100);
    expect(sent[0].name.endsWith('…')).toBe(true);
  });

  it('hata olursa boş liste gönderir ve günlüğe yazar', async () => {
    const i = interaction();
    const logger = fakeLogger();
    await handleAutocomplete(
      i,
      commandsWith(() => {
        throw new Error('bozuk');
      }),
      {},
      logger,
    );
    expect(i.respond).toHaveBeenCalledWith([]);
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('öneri fonksiyonu olmayan veya bilinmeyen komutta boş liste', async () => {
    const i = interaction('yok');
    await handleAutocomplete(i, commandsWith(undefined), {}, fakeLogger());
    expect(i.respond).toHaveBeenCalledWith([]);
  });

  it('yanıt gönderilemezse çökmez', async () => {
    const i = interaction();
    i.respond.mockRejectedValueOnce(new Error('Unknown interaction'));
    const logger = fakeLogger();
    await handleAutocomplete(
      i,
      commandsWith(() => []),
      {},
      logger,
    );
    expect(logger.warn).toHaveBeenCalledOnce();
  });
});
