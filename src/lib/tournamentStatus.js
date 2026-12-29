/**
 * Turnuva durum makinesi (docs/veri-modeli.md). Tek kaynak: servis katmanı kullanıcıya uygun
 * hatayı seçmek için, repository ise kural dışı bir geçişi hiç yazmamak için kullanır.
 *
 *   kayit_acik ─→ kayit_kapali ─→ devam_ediyor ─→ tamamlandi
 *        │              │               │
 *        └──────────────┴───────────────┴─→ iptal
 *   (kayit_acik → devam_ediyor de izinli: başlatınca kayıt aynı işlemde kapanır)
 */

/** @typedef {import('../db/repositories/tournamentRepository.js').TournamentStatus} TournamentStatus */

/** @type {Readonly<Record<TournamentStatus, readonly TournamentStatus[]>>} */
export const TRANSITIONS = Object.freeze({
  kayit_acik: Object.freeze(['kayit_kapali', 'devam_ediyor', 'iptal']),
  kayit_kapali: Object.freeze(['devam_ediyor', 'iptal']),
  devam_ediyor: Object.freeze(['tamamlandi', 'iptal']),
  tamamlandi: Object.freeze([]),
  iptal: Object.freeze([]),
});

/**
 * @param {TournamentStatus} from
 * @param {TournamentStatus} to
 * @returns {boolean}
 */
export function canTransition(from, to) {
  return Object.hasOwn(TRANSITIONS, from) && TRANSITIONS[from].includes(to);
}
