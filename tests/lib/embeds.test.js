import { describe, expect, it } from 'vitest';
import { COLORS } from '../../src/lib/constants.js';
import {
  createEmbed,
  errorEmbed,
  infoEmbed,
  LIMITS,
  successEmbed,
  truncate,
  warningEmbed,
} from '../../src/lib/embeds.js';

describe('embeds', () => {
  it('her tür doğru renkte', () => {
    expect(infoEmbed('a').data.color).toBe(COLORS.info);
    expect(successEmbed('a').data.color).toBe(COLORS.success);
    expect(warningEmbed('a').data.color).toBe(COLORS.warning);
    expect(errorEmbed('a', 'b').data.color).toBe(COLORS.error);
  });

  it('altbilgi ve zaman damgası ekler', () => {
    expect(infoEmbed('a').data.footer.text).toBe('Lumia');
    expect(infoEmbed('a', undefined, { tournamentName: 'Kış Kupası' }).data.footer.text).toBe(
      'Lumia • Kış Kupası',
    );
    expect(infoEmbed('a').data.timestamp).toBeDefined();
  });

  it('hata mesajı "ne oldu + ne yapmalısın" içerir', () => {
    const embed = errorEmbed('Turnuva bulunamadı.', 'Listeden seç.');
    expect(embed.data.description).toBe('Turnuva bulunamadı.\n→ Listeden seç.');
    expect(() => errorEmbed('Yalnızca ne oldu')).toThrow();
  });

  it('uzun başlığı 60 karaktere kısaltır', () => {
    const title = infoEmbed('x'.repeat(100)).data.title;
    expect(title).toHaveLength(LIMITS.title);
    expect(title.endsWith('…')).toBe(true);
    expect(truncate('kısa', 60)).toBe('kısa');
  });

  it('25 alandan fazlasına izin vermez', () => {
    const fields = Array.from({ length: 26 }, (_, i) => ({ name: `${i}`, value: 'v' }));
    expect(() => createEmbed({ color: COLORS.info, title: 'a', fields })).toThrow();
  });

  it('toplam 6000 karakteri aşınca hata verir', () => {
    const fields = Array.from({ length: 10 }, () => ({ name: 'a', value: 'x'.repeat(1000) }));
    expect(() => createEmbed({ color: COLORS.info, title: 'a', fields })).toThrow();
  });
});
