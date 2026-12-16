import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MEMORY_PATH, openDatabase } from '../../src/db/connection.js';
import { MigrationError, migrate, readMigrations } from '../../src/db/migrate.js';

const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}/`, import.meta.url));

/** @param {import('better-sqlite3').Database} db */
const tableNames = (db) =>
  db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => row.name);

describe('readMigrations', () => {
  it('dosyaları numara sırasıyla döndürür', () => {
    const migrations = readMigrations(fixture('migrations-ok'));
    expect(migrations.map((m) => [m.version, m.name])).toEqual([
      [1, '001_ilk.sql'],
      [2, '002_ikinci.sql'],
    ]);
  });

  it('numara boşluğunu reddeder', () => {
    expect(() => readMigrations(fixture('migrations-gap'))).toThrow(MigrationError);
  });

  it('geçersiz dosya adını reddeder', () => {
    expect(() => readMigrations(fixture('migrations-bad-name'))).toThrow(/Geçersiz migration/);
  });
});

describe('migrate', () => {
  let db;
  beforeEach(() => {
    db = openDatabase(MEMORY_PATH);
  });
  afterEach(() => db.close());

  it('bekleyen migrationları uygular ve schema_version tablosuna yazar', () => {
    expect(migrate(db, fixture('migrations-ok'))).toEqual(['001_ilk.sql', '002_ikinci.sql']);

    expect(tableNames(db)).toEqual(['deneme', 'schema_version']);
    const versions = db.prepare('SELECT version, name FROM schema_version ORDER BY version').all();
    expect(versions).toEqual([
      { version: 1, name: '001_ilk.sql' },
      { version: 2, name: '002_ikinci.sql' },
    ]);
    // 002 gerçekten uygulandı mı: yeni kolon var
    db.prepare('INSERT INTO deneme (ad, puan) VALUES (?, ?)').run('a', 5);
  });

  it('ikinci çalıştırmada hiçbir şey uygulamaz', () => {
    migrate(db, fixture('migrations-ok'));
    expect(migrate(db, fixture('migrations-ok'))).toEqual([]);
  });

  it('hatalı dosyanın değişikliklerini geri alır ve sürümü kaydetmez', () => {
    expect(() => migrate(db, fixture('migrations-broken'))).toThrow();
    expect(tableNames(db)).toEqual(['schema_version']);
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_version').get().n).toBe(0);
  });

  it('veritabanı koddan yeniyse durur', () => {
    migrate(db, fixture('migrations-ok'));
    db.prepare("INSERT INTO schema_version VALUES (3, '003_gelecek.sql', 'x')").run();
    expect(() => migrate(db, fixture('migrations-ok'))).toThrow(/koddan daha yeni/);
  });
});
