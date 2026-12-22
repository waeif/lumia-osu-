/**
 * Veri katmanının giriş noktası: bağlantıyı açar, migration'ları uygular, repository'leri oluşturur.
 * Uygulamanın geri kalanı veritabanına yalnızca buradan dönen `repos` üzerinden erişir.
 */
import { openDatabase } from './connection.js';
import { migrate } from './migrate.js';
import { createAuditRepository } from './repositories/auditRepository.js';
import { createMapPoolRepository } from './repositories/mapPoolRepository.js';
import { createGuildSettingsRepository } from './repositories/guildSettingsRepository.js';
import { createMatchReportRepository } from './repositories/matchReportRepository.js';
import { createMatchRepository } from './repositories/matchRepository.js';
import { createParticipantRepository } from './repositories/participantRepository.js';
import { createPlayerRepository } from './repositories/playerRepository.js';
import { createRankedMatchRepository } from './repositories/rankedMatchRepository.js';
import { createRatingRepository } from './repositories/ratingRepository.js';
import { createTournamentRepository } from './repositories/tournamentRepository.js';
import { createPoolTransactions } from './poolTransactions.js';
import { createRankedTransactions } from './rankedTransactions.js';
import { createTransactions } from './transactions.js';

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createRepositories(db) {
  const base = {
    players: createPlayerRepository(db),
    guildSettings: createGuildSettingsRepository(db),
    audit: createAuditRepository(db),
    tournaments: createTournamentRepository(db),
    participants: createParticipantRepository(db),
    matches: createMatchRepository(db),
    matchReports: createMatchReportRepository(db),
    ratings: createRatingRepository(db),
    rankedMatches: createRankedMatchRepository(db),
    mapPools: createMapPoolRepository(db),
  };
  // Çok tablolu işlemler (turnuvayı başlat, sonucu onayla, eşleşme kaydı) repository'leri kullanır.
  const transactions = Object.freeze({
    ...createTransactions(db, base),
    ...createRankedTransactions(db, base),
    ...createPoolTransactions(db, base),
  });
  return Object.freeze({ ...base, transactions });
}

/** @typedef {ReturnType<typeof createRepositories>} Repositories */

/**
 * @param {string} path Veritabanı dosya yolu veya `:memory:`
 * @returns {{ db: import('better-sqlite3').Database, repos: Repositories, applied: string[], close: () => void }}
 */
export function initDatabase(path) {
  const db = openDatabase(path);
  try {
    const applied = migrate(db);
    return { db, repos: createRepositories(db), applied, close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}
