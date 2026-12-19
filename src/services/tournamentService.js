/**
 * Turnuva iş kuralları. Discord'dan bağımsızdır; form değerleri düz metin olarak gelir.
 * Yetki kontrolü (organizatör) komut katmanında `lib/permissions.js` ile yapılır.
 */
import { UserError } from '../lib/errors.js';

/** Girdi sınırları (veritabanı CHECK kısıtlarıyla aynı). */
export const TOURNAMENT_LIMITS = Object.freeze({
  nameMax: 64,
  descriptionMax: 500,
  participantsMin: 2,
  participantsMax: 64,
  bestOf: Object.freeze([1, 3, 5, 7, 9, 11, 13]),
  /** osu! global rank üst sınırı (gerçekçi olmayan sayıları reddetmek için). */
  rankMax: 10_000_000,
});

/** @typedef {import('../db/repositories/tournamentRepository.js').TournamentStatus} TournamentStatus */

/**
 * İzinli durum geçişleri (docs/veri-modeli.md):
 * kayit_acik → kayit_kapali | devam_ediyor | iptal
 * kayit_kapali → devam_ediyor | iptal
 * devam_ediyor → tamamlandi | iptal
 * tamamlandi, iptal → (son durum, geçiş yok)
 * @type {Readonly<Record<TournamentStatus, readonly TournamentStatus[]>>}
 */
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

/**
 * Kontrol ve biçim karakterleri (sıfır genişlikli boşluk, yön değiştirme vb.) — adlarda
 * görünmez/yanıltıcı metin oluşturmasınlar diye reddedilir.
 */
const INVISIBLE = /[\p{Cc}\p{Cf}]/u;
/** Açıklamada satır sonu ve sekme serbest, diğer kontrol/biçim karakterleri yasak. */
const INVISIBLE_EXCEPT_NEWLINE = /\p{Cf}|[^\P{Cc}\n\r\t]/u;

/**
 * @typedef {object} TournamentForm Modal'dan gelen ham metinler
 * @property {string} name
 * @property {string} [description]
 * @property {string} maxParticipants
 * @property {string} [bestOf]
 * @property {string} [rankRange]
 */

/**
 * @typedef {object} ValidTournamentInput
 * @property {string} name
 * @property {string | null} description
 * @property {number} maxParticipants
 * @property {number} bestOf
 * @property {number | null} rankMin
 * @property {number | null} rankMax
 */

/**
 * @param {string} field Kullanıcıya görünen alan adı
 * @param {string} what
 * @param {string} next
 */
const fieldError = (field, what, next) => new UserError(`**${field}** alanı: ${what}`, next);

/**
 * "1.000", "1,000", "1 000" → 1000. Yalnızca rakam ve binlik ayırıcı kabul edilir.
 * @param {string} text
 * @returns {number | null} Geçersizse null
 */
function parsePositiveInt(text) {
  const digits = text.replace(/[.,\s]/g, '');
  if (!/^\d{1,9}$/.test(digits)) return null;
  const value = Number(digits);
  return value > 0 ? value : null;
}

/**
 * @param {string} raw
 * @returns {string}
 */
function validateName(raw) {
  const name = (raw ?? '').trim().replace(/ {2,}/g, ' ');
  if (name.length === 0) {
    throw fieldError('Ad', 'boş olamaz.', 'Turnuvaya bir ad ver (ör. "Kış Kupası 2026").');
  }
  if (name.length > TOURNAMENT_LIMITS.nameMax) {
    throw fieldError(
      'Ad',
      `en fazla ${TOURNAMENT_LIMITS.nameMax} karakter olabilir.`,
      'Daha kısa bir ad yaz.',
    );
  }
  if (INVISIBLE.test(name)) {
    throw fieldError('Ad', 'görünmeyen veya özel karakter içeriyor.', 'Adı elle yeniden yaz.');
  }
  return name;
}

/**
 * @param {string | undefined} raw
 * @returns {string | null}
 */
function validateDescription(raw) {
  const description = (raw ?? '').trim();
  if (description.length === 0) return null;
  if (description.length > TOURNAMENT_LIMITS.descriptionMax) {
    throw fieldError(
      'Açıklama',
      `en fazla ${TOURNAMENT_LIMITS.descriptionMax} karakter olabilir.`,
      'Açıklamayı kısalt.',
    );
  }
  if (INVISIBLE_EXCEPT_NEWLINE.test(description)) {
    throw fieldError(
      'Açıklama',
      'görünmeyen veya özel karakter içeriyor.',
      'Açıklamayı elle yeniden yaz.',
    );
  }
  return description;
}

/**
 * @param {string} raw
 * @returns {number}
 */
function validateMaxParticipants(raw) {
  const { participantsMin: min, participantsMax: max } = TOURNAMENT_LIMITS;
  const text = (raw ?? '').trim();
  const value = /^\d{1,3}$/.test(text) ? Number(text) : NaN;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw fieldError(
      'Kontenjan',
      `${min} ile ${max} arasında bir tam sayı olmalı.`,
      'Ör. `16` yaz.',
    );
  }
  return value;
}

/**
 * Boş → BO1. "5", "bo5", "BO 5" kabul edilir.
 * @param {string | undefined} raw
 * @returns {number}
 */
function validateBestOf(raw) {
  const text = (raw ?? '').trim();
  if (text.length === 0) return 1;
  const match = /^(?:bo\s*)?(\d{1,2})$/i.exec(text);
  const value = match ? Number(match[1]) : NaN;
  if (!TOURNAMENT_LIMITS.bestOf.includes(value)) {
    throw fieldError(
      'Maç formatı',
      `şunlardan biri olmalı: ${TOURNAMENT_LIMITS.bestOf.map((n) => `BO${n}`).join(', ')}.`,
      'Ör. `BO5` yaz veya BO1 için boş bırak.',
    );
  }
  return value;
}

/**
 * Boş → sınır yok. "1000-50000", "1.000 - 50.000" kabul edilir.
 * @param {string | undefined} raw
 * @returns {{ rankMin: number | null, rankMax: number | null }}
 */
function validateRankRange(raw) {
  const text = (raw ?? '').trim();
  if (text.length === 0) return { rankMin: null, rankMax: null };
  const parts = text.split(/\s*[-–]\s*/);
  const [min, max] = parts.length === 2 ? parts.map(parsePositiveInt) : [null, null];
  const next = 'Ör. `1000-50000` yaz (en iyi rank önce) veya sınır istemiyorsan boş bırak.';
  if (min === null || max === null) {
    throw fieldError('Rank aralığı', '"en iyi-en kötü" biçiminde iki pozitif sayı olmalı.', next);
  }
  if (min > max) {
    throw fieldError('Rank aralığı', 'ilk sayı ikinciden büyük olamaz.', next);
  }
  if (max > TOURNAMENT_LIMITS.rankMax) {
    throw fieldError(
      'Rank aralığı',
      `en fazla ${TOURNAMENT_LIMITS.rankMax.toLocaleString('tr-TR')} olabilir.`,
      next,
    );
  }
  return { rankMin: min, rankMax: max };
}

/**
 * Modal formunu doğrular ve temizler. İlk hatalı alanda, alan adını söyleyen bir hata fırlatır.
 * @param {TournamentForm} form
 * @returns {ValidTournamentInput}
 * @throws {UserError}
 */
export function validateTournamentForm(form) {
  return {
    name: validateName(form.name),
    description: validateDescription(form.description),
    maxParticipants: validateMaxParticipants(form.maxParticipants),
    bestOf: validateBestOf(form.bestOf),
    ...validateRankRange(form.rankRange),
  };
}

/**
 * @param {{ repos: import('../db/index.js').Repositories }} deps
 */
export function createTournamentService({ repos }) {
  return {
    /**
     * Formu doğrular, turnuvayı `kayit_acik` durumunda oluşturur ve denetim kaydı yazar.
     * @param {{ guildId: string, actorId: string, form: TournamentForm }} input
     * @returns {import('../db/repositories/tournamentRepository.js').Tournament}
     * @throws {UserError} Form geçersizse veya aynı adla aktif turnuva varsa
     */
    create({ guildId, actorId, form }) {
      const data = validateTournamentForm(form);
      const result = repos.transactions.createTournament(guildId, { ...data, createdBy: actorId });
      if (!result.ok) {
        throw new UserError(
          'Bu sunucuda aynı adla kaydı açık veya devam eden bir turnuva zaten var.',
          'Farklı bir ad seç (ör. sonuna sezon veya tarih ekle).',
        );
      }
      return repos.tournaments.findById(guildId, result.tournamentId);
    },

    /**
     * Duyuru mesajının yerini saklar; katılım değişince bu mesaj güncellenir.
     * @param {{ guildId: string, tournamentId: number, channelId: string, messageId: string }} input
     * @returns {boolean} false: turnuva bu sunucuda yok
     */
    attachAnnouncement({ guildId, tournamentId, channelId, messageId }) {
      return repos.tournaments.setAnnouncement(guildId, tournamentId, channelId, messageId);
    },
  };
}
