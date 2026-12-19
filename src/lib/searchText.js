/**
 * Arama için metin sadeleştirme. Discord'da turnuva adı yazarken Türkçe harflerin büyük/küçük
 * hâli ve Türkçe klavyesi olmayanların yazımı aynı sonucu versin:
 * "KIŞ", "kış", "kis" → "kis"; "İzmir", "IZMIR", "izmir" → "izmir".
 *
 * SQLite'ın LIKE araması büyük/küçük harfi yalnızca İngilizce harflerde eşleştirdiği için bu
 * fonksiyon veritabanı bağlantısında `lumia_fold()` adıyla SQL fonksiyonu olarak da kaydedilir.
 */

/** Türkçe harflerin Latin karşılıkları (küçük harfe çevrildikten sonra uygulanır). */
const TURKISH_TO_LATIN = Object.freeze({ ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c' });

/**
 * @param {string | null | undefined} text
 * @returns {string} Küçük harfli, aksansız metin (null/undefined için boş metin)
 */
export function foldForSearch(text) {
  if (typeof text !== 'string') return '';
  return text
    .toLocaleLowerCase('tr-TR') // "I" → "ı", "İ" → "i"
    .replace(/[ışğüöç]/g, (ch) => TURKISH_TO_LATIN[ch])
    .normalize('NFD')
    .replace(/\p{M}/gu, ''); // kalan aksanlar: â → a, é → e
}
