/**
 * Lumia'nın ortak sabitleri: renk paleti ve kavram emojileri.
 * Renkler yalnızca burada tanımlanır; komut dosyalarında renk yazılmaz.
 */

/** Embed renk paleti (Discord sayı biçiminde). */
export const COLORS = Object.freeze({
  info: 0x8b5cf6, // Lumia ana renk (mor)
  success: 0x22c55e,
  warning: 0xf59e0b,
  error: 0xef4444,
  osu: 0xff66aa, // osu! pembesi
});

/** Her yerde aynı kavram için aynı emoji kullanılır. */
export const EMOJI = Object.freeze({
  tournament: '🏆',
  match: '⚔️',
  elo: '📈',
  player: '👤',
  success: '✅',
  error: '❌',
  warning: '⚠️',
  info: 'ℹ️',
  queue: '🔎',
  team: '👥',
});

/**
 * Eşleştirme modu rozetleri (Faz 7): emoji + yazı.
 * @type {Readonly<Record<import('../db/repositories/ratingRepository.js').Mode, string>>}
 */
export const MODE_BADGES = Object.freeze({
  '1v1': '⚔️ 1v1',
  '2v2': '👥 2v2',
});

/** Embed altbilgisindeki uygulama adı. */
export const APP_NAME = 'Lumia';

/** Onay butonlarının geçerlilik süresi (geri alınamaz işlemler). */
export const CONFIRM_TIMEOUT_MS = 5 * 60_000;

/**
 * Turnuva durum rozetleri: emoji + yazı (anlam yalnızca renkle/emojiyle verilmez).
 * @type {Readonly<Record<import('../db/repositories/tournamentRepository.js').TournamentStatus, string>>}
 */
export const TOURNAMENT_STATUS_BADGES = Object.freeze({
  kayit_acik: '🟢 Kayıt açık',
  kayit_kapali: '🟡 Kayıt kapalı',
  devam_ediyor: '🔵 Devam ediyor',
  tamamlandi: '⚪ Tamamlandı',
  iptal: '🔴 İptal',
});

/**
 * Maç durumlarının kullanıcıya görünen adı (anlam yalnızca simgeyle verilmez).
 * @type {Readonly<Record<import('../db/repositories/matchRepository.js').MatchStatus, string>>}
 */
export const MATCH_STATUS_LABELS = Object.freeze({
  bekliyor: 'Bekliyor',
  bildirildi: 'Bildirildi',
  itiraz: 'İtiraz',
  onaylandi: 'Tamamlandı',
  duzeltildi: 'Düzeltildi',
  bay: 'Bay',
});
