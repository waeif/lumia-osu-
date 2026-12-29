/**
 * osu! API hatalarını kullanıcıya gösterilecek "ne oldu + ne yapmalısın" mesajlarına çevirir.
 * Teknik ayrıntı (durum kodu, İngilizce mesaj) kullanıcıya gösterilmez; osuApi zaten günlüğe yazar.
 */
import { UserError } from '../lib/errors.js';
import { OsuApiError } from './osuApi.js';

/**
 * @param {unknown} error
 * @param {{ userInput?: string }} [context] not_found mesajında aranan ad gösterilir
 * @returns {unknown} OsuApiError ise UserError (`cause` = OsuApiError), değilse aynı hata
 */
export function toUserError(error, { userInput } = {}) {
  if (!(error instanceof OsuApiError)) return error;
  // Kaynak hata `cause` olarak saklanır: toplu yükleme gibi çağıranlar altyapı hatasını ayırt eder.
  return Object.assign(convert(error, userInput), { cause: error });
}

/**
 * @param {OsuApiError} error
 * @param {string | undefined} userInput
 * @returns {UserError}
 */
function convert(error, userInput) {
  switch (error.kind) {
    case 'not_found':
      return new UserError(
        userInput
          ? `"${userInput}" adında bir osu! oyuncusu bulunamadı.`
          : 'Bu osu! hesabı bulunamadı.',
        '`osu_kullanici` parametresini kontrol et: adı osu! profilindeki gibi yaz veya sayısal ID gir.',
      );
    case 'rate_limited':
      return new UserError(
        'osu! şu an çok fazla istek alıyor.',
        `${error.retryAfterSeconds ?? 60} saniye sonra tekrar dene.`,
      );
    case 'auth':
      return new UserError(
        'osu! bağlantısı şu an kullanılamıyor.',
        'Sunucu yöneticisine haber ver (botun osu! ayarlarının kontrol edilmesi gerekiyor).',
      );
    default:
      return new UserError('osu! şu an yanıt vermiyor.', 'Birazdan tekrar dene.');
  }
}
