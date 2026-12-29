/**
 * Veritabanı yedeği alır: npm run backup
 * Yedek, veritabanı dosyasının yanındaki `backups/` klasörüne yazılır
 * (varsayılan: ./data/backups/lumia-YYYYMMDD.db); son 7 yedek saklanır. Bot çalışırken de güvenle çalıştırılabilir.
 *
 * Yalnızca DATABASE_PATH gerekir; Discord/osu! anahtarları okunmaz.
 */
import { dirname, join } from 'node:path';
import { KEEP_BACKUPS, backupDatabase, pruneBackups } from './db/backup.js';

const DEFAULT_DATABASE_PATH = './data/lumia.db';
const databasePath = process.env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH;
const backupsDir = join(dirname(databasePath), 'backups');

try {
  const file = await backupDatabase(databasePath, backupsDir);
  console.log(`✅ Yedek alındı: ${file}`);
  // Yalnızca yeni yedek sağlam alındıktan sonra eskiler silinir.
  const removed = pruneBackups(backupsDir);
  if (removed.length > 0) {
    console.log(`🗑️ Son ${KEEP_BACKUPS} yedek tutuldu, silinen: ${removed.join(', ')}`);
  }
} catch (error) {
  console.error(`❌ Yedek alınamadı: ${error.message}`);
  console.error('DATABASE_PATH değerini kontrol et; bot en az bir kez açılmış olmalı.');
  process.exit(1);
}
