/**
 * Sayfalı listeler için ortak yardımcı. Sayfa numarası 1'den başlar.
 */

export const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 25;

/**
 * @typedef {object} PageOptions
 * @property {number} [page] 1'den başlar (varsayılan 1)
 * @property {number} [pageSize] 1–25 (varsayılan 10)
 */

/**
 * @template T
 * @typedef {object} Page
 * @property {T[]} items
 * @property {number} total Toplam kayıt sayısı (sayfa sayısını hesaplamak için)
 * @property {number} page
 * @property {number} pageSize
 */

/**
 * Geçersiz değerleri güvenli sınırlara çeker.
 * @param {PageOptions} [options]
 * @returns {{ page: number, pageSize: number, limit: number, offset: number }}
 */
export function normalizePage({ page = 1, pageSize = DEFAULT_PAGE_SIZE } = {}) {
  const safePage = Number.isInteger(page) && page >= 1 ? page : 1;
  const safeSize = Number.isInteger(pageSize)
    ? Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE)
    : DEFAULT_PAGE_SIZE;
  return {
    page: safePage,
    pageSize: safeSize,
    limit: safeSize,
    offset: (safePage - 1) * safeSize,
  };
}

/**
 * LIKE araması için kullanıcı metnindeki joker karakterleri (% _ \) etkisizleştirir.
 * Sorguda `LIKE ? ESCAPE '\'` ile birlikte kullanılır.
 * @param {string} text
 * @returns {string}
 */
export function escapeLike(text) {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
