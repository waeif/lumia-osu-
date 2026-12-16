import { describe, expect, it } from 'vitest';
import { escapeLike, normalizePage } from '../../src/db/pagination.js';

describe('normalizePage', () => {
  it('varsayılan: 1. sayfa, 10 kayıt', () => {
    expect(normalizePage()).toEqual({ page: 1, pageSize: 10, limit: 10, offset: 0 });
  });

  it('offset hesaplar', () => {
    expect(normalizePage({ page: 3, pageSize: 10 }).offset).toBe(20);
  });

  it('geçersiz değerleri güvenli sınırlara çeker', () => {
    expect(normalizePage({ page: 0 }).page).toBe(1);
    expect(normalizePage({ page: -5 }).page).toBe(1);
    expect(normalizePage({ page: 1.5 }).page).toBe(1);
    expect(normalizePage({ pageSize: 1000 }).pageSize).toBe(25);
    expect(normalizePage({ pageSize: 0 }).pageSize).toBe(1);
  });
});

describe('escapeLike', () => {
  it('joker karakterleri etkisizleştirir', () => {
    expect(escapeLike('100%_a\\b')).toBe('100\\%\\_a\\\\b');
    expect(escapeLike('Kış Kupası')).toBe('Kış Kupası');
  });
});
