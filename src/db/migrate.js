/**
 * Basit migration sistemi.
 *
 * `src/db/migrations/` içindeki `NNN_kisa_ad.sql` dosyaları numara sırasıyla çalışır.
 * Uygulanan her dosya `schema_version` tablosuna yazılır; bot her açıldığında yalnızca
 * henüz uygulanmamış dosyalar çalışır. Her dosya kendi transaction'ı içinde uygulanır:
 * dosyanın ortasında hata olursa o dosyadaki hiçbir değişiklik kalmaz.
 *
 * Kural: Uygulanmış bir migration dosyası sonradan DEĞİŞTİRİLMEZ; değişiklik için yeni dosya eklenir.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Projedeki migration klasörü. */
export const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));

/** Dosya adı biçimi: üç haneli numara, alt çizgi, küçük harf/rakam/alt çizgi. Ör. `001_baslangic_semasi.sql` */
const FILE_NAME = /^(\d{3})_[a-z0-9_]+\.sql$/;

export class MigrationError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'MigrationError';
  }
}

/**
 * @typedef {object} Migration
 * @property {number} version
 * @property {string} name Dosya adı
 * @property {string} path Tam dosya yolu
 */

/**
 * Klasördeki migration dosyalarını okur ve numaralarını denetler:
 * numaralar 1'den başlamalı, boşluksuz ve tekrarsız artmalı.
 *
 * @param {string} dir
 * @returns {Migration[]} Numara sırasıyla
 * @throws {MigrationError}
 */
export function readMigrations(dir) {
  const files = readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const migrations = files.map((file) => {
    const match = FILE_NAME.exec(file);
    if (!match) {
      throw new MigrationError(
        `Geçersiz migration dosya adı: ${file} (beklenen biçim: 001_kisa_ad.sql)`,
      );
    }
    return { version: Number(match[1]), name: file, path: join(dir, file) };
  });

  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new MigrationError(
        `Migration numaraları 1'den başlayıp boşluksuz ve tekrarsız artmalı: ${migration.name} dosyasının numarası ${index + 1} olmalı.`,
      );
    }
  });

  return migrations;
}

/**
 * Bekleyen migration'ları sırayla uygular.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {string} [dir] Varsayılan: projedeki migration klasörü
 * @returns {string[]} Bu çağrıda uygulanan dosyaların adları
 * @throws {MigrationError} Dosya adları hatalıysa veya veritabanı koddan daha yeni bir şemadaysa
 */
export function migrate(db, dir = MIGRATIONS_DIR) {
  const migrations = readMigrations(dir);

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      version    INTEGER PRIMARY KEY,
      name       TEXT    NOT NULL,
      applied_at TEXT    NOT NULL
    ) STRICT
  `);

  const current =
    db.prepare('SELECT MAX(version) AS version FROM schema_version').get().version ?? 0;

  if (current > migrations.length) {
    throw new MigrationError(
      `Veritabanı şeması (sürüm ${current}) koddan daha yeni (sürüm ${migrations.length}). Botun güncel sürümünü çalıştır.`,
    );
  }

  const record = db.prepare(
    'INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)',
  );
  const applied = [];

  for (const migration of migrations.slice(current)) {
    const sql = readFileSync(migration.path, 'utf8');
    db.transaction(() => {
      db.exec(sql);
      record.run(migration.version, migration.name, new Date().toISOString());
    })();
    applied.push(migration.name);
  }

  return applied;
}
