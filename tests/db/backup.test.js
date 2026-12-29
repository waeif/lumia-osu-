import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { backupDatabase, backupFileName, pruneBackups } from '../../src/db/backup.js';
import { initDatabase } from '../../src/db/index.js';
import { GUILD_A } from '../helpers/db.js';

const DAY = new Date('2026-12-16T21:30:00.000Z');

describe('backupFileName', () => {
  it('UTC tarihle lumia-YYYYMMDD.db üretir', () => {
    expect(backupFileName(DAY)).toBe('lumia-20261216.db');
    expect(backupFileName(new Date('2027-01-05T00:00:00.000Z'))).toBe('lumia-20270105.db');
  });
});

describe('backupDatabase', () => {
  let dir, dbPath, backupsDir, live;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lumia-yedek-'));
    dbPath = join(dir, 'data', 'lumia.db');
    backupsDir = join(dir, 'data', 'backups');
    live = initDatabase(dbPath);
  });
  afterEach(() => {
    live.close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Yedeği salt okunur açıp turnuva adlarını okur. */
  const tournamentNames = (file) => {
    const copy = new Database(file, { readonly: true, fileMustExist: true });
    try {
      return copy
        .prepare('SELECT name FROM tournaments ORDER BY id')
        .all()
        .map((r) => r.name);
    } finally {
      copy.close();
    }
  };

  const createTournament = (name) =>
    live.repos.tournaments.create(GUILD_A, {
      name,
      maxParticipants: 8,
      createdBy: '100000000000000001',
    });

  it('bot çalışırken (bağlantı açık, veri WAL dosyasında) tutarlı yedek alır', async () => {
    createTournament('Kış Kupası');

    const file = await backupDatabase(dbPath, backupsDir, DAY);

    expect(file).toBe(join(backupsDir, 'lumia-20261216.db'));
    expect(tournamentNames(file)).toEqual(['Kış Kupası']);
    // Tek dosya: geçici dosya ve -wal/-shm yok
    expect(readdirSync(backupsDir)).toEqual(['lumia-20261216.db']);
    const copy = new Database(file, { readonly: true });
    expect(copy.pragma('journal_mode', { simple: true })).toBe('delete');
    copy.close();
  });

  it('aynı gün ikinci yedek öncekinin üzerine yazar', async () => {
    createTournament('Birinci');
    await backupDatabase(dbPath, backupsDir, DAY);
    createTournament('İkinci');
    const file = await backupDatabase(dbPath, backupsDir, DAY);

    expect(tournamentNames(file)).toEqual(['Birinci', 'İkinci']);
    expect(readdirSync(backupsDir)).toEqual(['lumia-20261216.db']);
  });

  it('önceki denemeden kalan geçici dosya yedeği bozmaz', async () => {
    createTournament('Kış Kupası');
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, 'lumia-20261216.db.tmp'), 'yarım kalmış çöp');

    const file = await backupDatabase(dbPath, backupsDir, DAY);
    expect(tournamentNames(file)).toEqual(['Kış Kupası']);
  });

  it('kaynak veritabanı yoksa anlaşılır hata verir ve klasör oluşturmaz', async () => {
    const missingBackups = join(dir, 'yok', 'backups');
    await expect(backupDatabase(join(dir, 'yok', 'lumia.db'), missingBackups, DAY)).rejects.toThrow(
      /bulunamadı/,
    );
    expect(existsSync(missingBackups)).toBe(false);
  });
});

describe('pruneBackups', () => {
  it('en yeni 7 yedeği tutar; başka adlı dosyalara dokunmaz', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lumia-yedek-'));
    try {
      const names = Array.from(
        { length: 9 },
        (_, i) => `lumia-202701${String(i + 1).padStart(2, '0')}.db`,
      );
      const other = ['elle-kopya.db', 'lumia-20260101.db.tmp', 'lumia-onemli.db'];
      for (const name of [...names, ...other]) writeFileSync(join(dir, name), '');
      expect(pruneBackups(dir).sort()).toEqual(['lumia-20270101.db', 'lumia-20270102.db']);
      expect(readdirSync(dir).sort()).toEqual([...names.slice(2), ...other].sort());
      expect(pruneBackups(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
