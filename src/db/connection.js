/**
 * SQLite bağlantısı. Veritabanına uygulama genelinde tek bir bağlantı ile erişilir;
 * better-sqlite3 senkron çalıştığı için bağlantı havuzu gerekmez.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { foldForSearch } from '../lib/searchText.js';

/** Bellek içi veritabanı (testler için). */
export const MEMORY_PATH = ':memory:';

/**
 * Veritabanını açar ve bağlantı ayarlarını uygular:
 * - `journal_mode = WAL`: okuma ve yazma birbirini beklemez (bellek içi veritabanında geçerli değildir).
 * - `foreign_keys = ON`: SQLite'ta varsayılan olarak kapalıdır; ilişki kuralları her bağlantıda açılmalı.
 * - `busy_timeout = 5000`: yedekleme gibi başka bir işlem dosyayı kilitlerse hemen hata vermek yerine 5 sn bekler.
 * - `lumia_fold(metin)`: Türkçe harf duyarlı arama için SQL fonksiyonu (bkz. lib/searchText.js).
 *
 * Dosyanın bulunduğu klasör yoksa oluşturulur (ör. `./data/`).
 *
 * @param {string} path Veritabanı dosya yolu veya `:memory:`
 * @returns {import('better-sqlite3').Database}
 */
export function openDatabase(path) {
  if (path !== MEMORY_PATH) {
    mkdirSync(dirname(path), { recursive: true });
  }

  const db = new Database(path);
  try {
    if (path !== MEMORY_PATH) {
      db.pragma('journal_mode = WAL');
    }
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    db.function('lumia_fold', { deterministic: true }, foldForSearch);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}
