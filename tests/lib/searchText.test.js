import { describe, expect, it } from 'vitest';
import { foldForSearch } from '../../src/lib/searchText.js';

describe('foldForSearch', () => {
  it.each([
    ['Kış Kupası', 'kis kupasi'],
    ['KIŞ KUPASI', 'kis kupasi'],
    ['İzmir', 'izmir'],
    ['IZMIR', 'izmir'],
    ['Çağrı Öğüt', 'cagri ogut'],
    ['Kâğıt', 'kagit'],
    ['Café', 'cafe'],
    ['osu! 100%', 'osu! 100%'],
  ])('"%s" → "%s"', (input, expected) => {
    expect(foldForSearch(input)).toBe(expected);
  });

  it('metin olmayan değerde boş metin', () => {
    expect(foldForSearch(null)).toBe('');
    expect(foldForSearch(undefined)).toBe('');
  });
});
