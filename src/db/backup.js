/**
 * Veritabanı yedeği. SQLite'ın çevrimiçi yedekleme özelliği (`db.backup`) kullanılır:
 * bot çalışırken de güvenlidir ve WAL dosyasındaki henüz ana dosyaya işlenmemiş veriyi de içerir.
 * (Dosyayı doğrudan kopyalamak WAL modunda eksik veya bozuk yedek üretebilir.)
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';

/**
 * Yedek dosya adı: `lumia-YYYYMMDD.db` (tarih UTC). Aynı gün alınan yedek öncekinin üzerine yazılır.
 * @param {Date} date
 * @returns {string}
 */
export function backupFileName(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `lumia-${y}${m}${d}.db`;
}

/**
 * Veritabanını yedekler ve yedeğin bütünlüğünü denetler.
 * Yedek önce geçici dosyaya yazılır, denetimden geçince asıl adına taşınır: yarıda kalan
 * bir yedekleme eski (sağlam) yedeği bozmaz.
 *
 * @param {string} sourcePath Yedeklenecek veritabanı dosyası
 * @param {string} backupsDir Yedek klasörü (yoksa oluşturulur)
 * @param {Date} [date]
 * @returns {Promise<string>} Yedek dosyasının yolu
 * @throws {Error} Kaynak dosya yoksa veya yedek bütünlük denetiminden geçmezse
 */
export async function backupDatabase(sourcePath, backupsDir, date = new Date()) {
  if (!existsSync(sourcePath)) {
    throw new Error(`Yedeklenecek veritabanı bulunamadı: ${sourcePath}`);
  }
  mkdirSync(backupsDir, { recursive: true });

  const target = join(backupsDir, backupFileName(date));
  const temp = `${target}.tmp`;
  rmSync(temp, { force: true });

  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    await source.backup(temp);
  } finally {
    source.close();
  }

  // Yedek kaynağın WAL ayarını taşır; tek başına taşınabilir tek bir dosya olması için
  // klasik günlük moduna çevrilir (yanında -wal/-shm dosyası gerekmez).
  const copy = new Database(temp);
  let integrity;
  try {
    copy.pragma('journal_mode = DELETE');
    integrity = copy.pragma('integrity_check', { simple: true });
  } finally {
    copy.close();
  }
  if (integrity !== 'ok') {
    rmSync(temp, { force: true });
    throw new Error(`Yedek bütünlük denetiminden geçmedi: ${integrity}`);
  }

  renameSync(temp, target);
  return target;
}

/** Saklanan günlük yedek sayısı. */
export const KEEP_BACKUPS = 7;

/**
 * En yeni `keep` yedek dışındakileri siler. Yalnızca `lumia-YYYYMMDD.db` adlı dosyalara dokunur;
 * elle kopyalanmış başka adlı yedekler kalır.
 * @param {string} backupsDir
 * @param {number} [keep]
 * @returns {string[]} Silinen dosya adları
 */
export function pruneBackups(backupsDir, keep = KEEP_BACKUPS) {
  // Tarih adın içinde YYYYMMDD olduğu için ad sırası tarih sırasıdır.
  const files = readdirSync(backupsDir)
    .filter((name) => /^lumia-\d{8}\.db$/.test(name))
    .sort()
    .reverse();
  const old = files.slice(keep);
  for (const name of old) rmSync(join(backupsDir, name), { force: true });
  return old;
}
