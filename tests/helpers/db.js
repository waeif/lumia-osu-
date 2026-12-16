/**
 * Testler için temiz, şeması kurulmuş bellek içi veritabanı.
 * Kullanım: `const t = createTestDb(); ... t.close();`
 */
import { MEMORY_PATH } from '../../src/db/connection.js';
import { initDatabase } from '../../src/db/index.js';

export const GUILD_A = '111111111111111111';
export const GUILD_B = '222222222222222222';

export function createTestDb() {
  return initDatabase(MEMORY_PATH);
}
