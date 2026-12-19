import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MEMORY_PATH, openDatabase } from '../../src/db/connection.js';

describe('openDatabase', () => {
  const tempDirs = [];
  const openDbs = [];

  afterEach(() => {
    for (const db of openDbs.splice(0)) db.close();
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** Geçici klasörde (henüz var olmayan bir alt klasörle) dosya yolu üretir. */
  function tempDbPath() {
    const dir = mkdtempSync(join(tmpdir(), 'lumia-db-'));
    tempDirs.push(dir);
    return join(dir, 'alt-klasor', 'lumia.db');
  }

  it('dosya veritabanını WAL modunda ve yabancı anahtarlar açık olarak açar', () => {
    const db = openDatabase(tempDbPath());
    openDbs.push(db);

    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
  });

  it('bellek içi veritabanında yabancı anahtarları açar', () => {
    const db = openDatabase(MEMORY_PATH);
    openDbs.push(db);

    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('Türkçe arama fonksiyonunu (lumia_fold) kaydeder', () => {
    const db = openDatabase(MEMORY_PATH);
    openDbs.push(db);

    expect(db.prepare("SELECT lumia_fold('KIŞ İzmir') AS v").get().v).toBe('kis izmir');
    expect(db.prepare('SELECT lumia_fold(NULL) AS v').get().v).toBe('');
  });

  it('yabancı anahtar kuralını gerçekten uygular', () => {
    const db = openDatabase(MEMORY_PATH);
    openDbs.push(db);
    db.exec(`
      CREATE TABLE ebeveyn (id INTEGER PRIMARY KEY);
      CREATE TABLE cocuk (id INTEGER PRIMARY KEY, ebeveyn_id INTEGER NOT NULL REFERENCES ebeveyn(id));
    `);

    expect(() => db.prepare('INSERT INTO cocuk (ebeveyn_id) VALUES (?)').run(99)).toThrow(
      /FOREIGN KEY/,
    );
  });

  it('kapatıp yeniden açınca veri korunur', () => {
    const path = tempDbPath();
    const first = openDatabase(path);
    first.exec('CREATE TABLE deneme (deger TEXT)');
    first.prepare('INSERT INTO deneme (deger) VALUES (?)').run('kalıcı');
    first.close();

    const second = openDatabase(path);
    openDbs.push(second);
    expect(second.prepare('SELECT deger FROM deneme').get()).toEqual({ deger: 'kalıcı' });
  });
});
