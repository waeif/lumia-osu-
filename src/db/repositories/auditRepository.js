/**
 * audit_log tablosu — kritik işlemlerin kaydı: kim, ne, ne zaman.
 *
 * Güvenlik: `details` içinde gizli değer (token, doğrulama kodu, parola…) saklanmaz.
 * Bu kural yalnızca belgede kalmasın diye `log` bu adlarda bir alan görürse kaydı yazmaz
 * ve hata fırlatır — bu bir programlama hatasıdır, testte yakalanmalıdır.
 */

/** Anahtar adında bunlardan biri geçerse (büyük/küçük harf fark etmez) gizli sayılır. */
const SECRET_KEY_PARTS = ['token', 'secret', 'password', 'authorization'];
/** Tam olarak bu adlara sahip anahtarlar da gizlidir (doğrulama kodu). */
const SECRET_KEYS = new Set(['code', 'verifycode', 'verificationcode']);

/**
 * @param {string} key
 * @returns {boolean}
 */
function isSecretKey(key) {
  const lower = key.toLowerCase();
  return SECRET_KEYS.has(lower) || SECRET_KEY_PARTS.some((part) => lower.includes(part));
}

/**
 * İç içe nesnelerde de gizli alan adı arar.
 * @param {unknown} value
 * @returns {string | null} Bulunan ilk gizli anahtar adı
 */
export function findSecretKey(value) {
  if (value === null || typeof value !== 'object') return null;
  for (const [key, inner] of Object.entries(value)) {
    if (isSecretKey(key)) return key;
    const nested = findSecretKey(inner);
    if (nested) return nested;
  }
  return null;
}

/**
 * @typedef {object} AuditEntry
 * @property {string | null} guildId null: sunucudan bağımsız işlem (ör. hesap kaldırma)
 * @property {string} actorId İşlemi yapan Discord kullanıcısı
 * @property {string} action Ör. "turnuva_olustur", "sonuc_duzelt"
 * @property {string} [targetType] Ör. "tournament", "match", "player"
 * @property {number} [targetId]
 * @property {Record<string, unknown>} [details] JSON olarak saklanır; gizli değer içeremez
 */

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createAuditRepository(db) {
  const insert = db.prepare(`
    INSERT INTO audit_log (guild_id, actor_discord_id, action, target_type, target_id, details)
    VALUES (@guildId, @actorId, @action, @targetType, @targetId, @details)`);

  return {
    /**
     * @param {AuditEntry} entry
     * @returns {number} Kaydın kimliği
     * @throws {Error} details gizli bir alan içeriyorsa
     */
    log({ guildId, actorId, action, targetType = null, targetId = null, details = null }) {
      const secretKey = findSecretKey(details);
      if (secretKey) {
        throw new Error(`audit_log details gizli bir alan içeremez: "${secretKey}"`);
      }
      const result = insert.run({
        guildId,
        actorId,
        action,
        targetType,
        targetId,
        details: details === null ? null : JSON.stringify(details),
      });
      return Number(result.lastInsertRowid);
    },
  };
}
