/**
 * Veritabanı hatalarını tanıma yardımcıları.
 * Repository'ler beklenen durumları (ör. aynı kayıt ikinci kez) hata fırlatmak yerine
 * `false` döndürerek bildirir; bunun için hata kodunu tanımak gerekir.
 */

/**
 * UNIQUE veya PRIMARY KEY kısıtı ihlali mi?
 * @param {unknown} error
 * @returns {boolean}
 */
export function isUniqueViolation(error) {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'SQLITE_CONSTRAINT_UNIQUE' || error.code === 'SQLITE_CONSTRAINT_PRIMARYKEY')
  );
}
