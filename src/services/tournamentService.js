/**
 * Turnuva iş kuralları. Discord'dan bağımsızdır; form değerleri düz metin olarak gelir.
 * Yetki kontrolü (organizatör) komut katmanında `lib/permissions.js` ile yapılır.
 */
import { randomBytes } from 'node:crypto';
import { DEFAULT_PAGE_SIZE } from '../db/pagination.js';
import { CONFIRM_TIMEOUT_MS } from '../lib/constants.js';
import { UserError } from '../lib/errors.js';
import { canTransition } from '../lib/tournamentStatus.js';
import { requireTournamentManager } from '../lib/permissions.js';
import { bracketSize, generateBracket, seedParticipants } from './bracket.js';
import { logger as defaultLogger } from '../lib/logger.js';
import { OsuApiError, PROFILE_CACHE_TTL_MS } from './osuApi.js';
import { toUserError } from './osuErrors.js';

/** Girdi sınırları (veritabanı CHECK kısıtlarıyla aynı). */
export const TOURNAMENT_LIMITS = Object.freeze({
  nameMax: 64,
  descriptionMax: 500,
  participantsMin: 2,
  participantsMax: 64,
  bestOf: Object.freeze([1, 3, 5, 7, 9, 11, 13]),
  /** osu! global rank üst sınırı (gerçekçi olmayan sayıları reddetmek için). */
  rankMax: 10_000_000,
  cancelReasonMax: 200,
});

/**
 * İptal sebebini doğrular: boş olamaz, en fazla 200 karakter, görünmeyen karakter yok.
 * @param {string} raw
 * @returns {string} Temizlenmiş sebep
 * @throws {UserError}
 */
export function validateCancelReason(raw) {
  const reason = (raw ?? '').trim().replace(/\s{2,}/g, ' ');
  if (reason.length === 0) {
    throw new UserError('**sebep** boş olamaz.', 'Katılımcıların göreceği kısa bir sebep yaz.');
  }
  if (reason.length > TOURNAMENT_LIMITS.cancelReasonMax) {
    throw new UserError(
      `**sebep** en fazla ${TOURNAMENT_LIMITS.cancelReasonMax} karakter olabilir.`,
      'Sebebi kısalt.',
    );
  }
  if (/[\p{Cc}\p{Cf}]/u.test(reason)) {
    throw new UserError(
      '**sebep** görünmeyen veya özel karakter içeriyor.',
      'Sebebi elle yeniden yaz.',
    );
  }
  return reason;
}

/** @typedef {import('../db/repositories/tournamentRepository.js').TournamentStatus} TournamentStatus */

// Durum makinesi tek kaynakta; servis kullananlar için buradan da dışa verilir.
export { canTransition, TRANSITIONS } from '../lib/tournamentStatus.js';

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
 * Oyuncunun rank'ı turnuvanın rank aralığında mı? Aralık yoksa herkes uygundur.
 * @param {number | null} rank Güncel global rank (null: rank yok / etkin değil)
 * @param {{ rankMin: number | null, rankMax: number | null }} tournament
 * @returns {boolean}
 */
export function isRankAllowed(rank, { rankMin, rankMax }) {
  if (rankMin === null || rankMax === null) return true;
  return Number.isInteger(rank) && rank >= rankMin && rank <= rankMax;
}

/**
 * Kayıt kapatılamadığında güncel duruma göre açıklama.
 * @param {TournamentStatus | undefined} status
 * @returns {UserError}
 */
function cannotCloseError(status) {
  switch (status) {
    case 'kayit_kapali':
      return new UserError(
        'Bu turnuvanın kaydı zaten kapalı.',
        'Turnuvayı başlatmak için `/turnuva baslat` kullan.',
      );
    case 'devam_ediyor':
      return new UserError(
        'Bu turnuva zaten başladı; kayıt otomatik olarak kapandı.',
        'Turnuvanın durumunu `/turnuva bilgi` ile görebilirsin.',
      );
    case undefined:
      return new UserError('Bu turnuva bulunamadı.', 'Turnuvayı listeden seç.');
    default:
      return new UserError(
        'Bu turnuva bitti veya iptal edildi; kaydı kapatılamaz.',
        'Yeni bir turnuva için `/turnuva olustur` kullan.',
      );
  }
}

/** Bir kişinin aynı sunucuda aynı anda açık tutabileceği (bitmemiş) turnuva sayısı. */
export const MAX_ACTIVE_TOURNAMENTS_PER_CREATOR = 1;

/** Başlatılabilen durumlar: kaydı açıksa kayıt da aynı işlemde kapanır. */
export const START_STATUSES = Object.freeze(['kayit_acik', 'kayit_kapali']);

/** Başlatmak için gereken en az katılımcı. */
export const MIN_START_PARTICIPANTS = 2;

/**
 * Turnuva başlatılamıyorsa güncel duruma göre ne yapılacağını söyleyen hata.
 * @param {string | undefined} status
 */
function cannotStartError(status) {
  switch (status) {
    case 'devam_ediyor':
      return new UserError(
        'Bu turnuva zaten başladı.',
        'Turnuvanın durumunu `/turnuva bilgi` ile görebilirsin.',
      );
    case undefined:
      return new UserError(
        'Bu turnuva bulunamadı.',
        'Turnuvayı `/turnuva baslat` listesinden seç.',
      );
    default:
      return new UserError(
        'Bu turnuva bitti veya iptal edildi; başlatılamaz.',
        'Yeni bir turnuva için `/turnuva olustur` kullan.',
      );
  }
}

const TOO_FEW_TO_START = (count) =>
  new UserError(
    `Turnuvayı başlatmak için en az ${MIN_START_PARTICIPANTS} katılımcı gerekir (şu an ${count}).`,
    'Kayıt açıksa oyuncuların katılmasını bekle; gerekirse turnuvayı `/turnuva iptal` ile iptal et.',
  );

const NOT_LINKED_TO_CREATE = () =>
  new UserError(
    'Turnuva açmak için osu! hesabının bağlı olması gerekir.',
    'Önce `/hesap bagla` ile osu! hesabını bağla.',
  );

const ACTIVE_TOURNAMENT_EXISTS = () =>
  new UserError(
    'Zaten açtığın ve henüz bitmemiş bir turnuvan var.',
    'Yeni bir turnuva açmadan önce onu bitir veya `/turnuva iptal` ile iptal et.',
  );

/** İptal edilebilen durumlar: bitmemiş turnuvalar. */
export const CANCELLABLE_STATUSES = Object.freeze(['kayit_acik', 'kayit_kapali', 'devam_ediyor']);

const ALREADY_FINISHED = () =>
  new UserError(
    'Bu turnuva zaten bitti veya iptal edildi.',
    'Durumunu `/turnuva bilgi` ile görebilirsin.',
  );

const CONFIRMATION_GONE = () =>
  new UserError(
    'Bu onay artık geçerli değil (süresi doldu ya da zaten kullanıldı).',
    '`/turnuva iptal` komutunu tekrar çalıştır.',
  );

/** Oyuncu kendi isteğiyle yalnızca kayıt açıkken ayrılabilir. */
export const LEAVE_STATUSES = Object.freeze(['kayit_acik']);

/** Komut/buton katmanının kullanıcıya göstereceği katılım sonuçları. */
const JOIN_ERRORS = Object.freeze({
  turnuva_yok: () =>
    new UserError('Bu turnuva bulunamadı.', 'Turnuvayı `/turnuva katil` listesinden seç.'),
  zaten_kayitli: () =>
    new UserError(
      'Bu turnuvaya zaten kayıtlısın.',
      'Ayrılmak istersen duyurudaki 🚪 Ayrıl butonunu kullan.',
    ),
  kayit_kapali: () =>
    new UserError(
      'Bu turnuvanın kaydı açık değil.',
      'Kaydı açık turnuvaları `/turnuva katil` listesinde görebilirsin.',
    ),
  kontenjan_dolu: () =>
    new UserError(
      'Bu turnuvanın kontenjanı dolu.',
      'Biri ayrılırsa yer açılır; daha sonra tekrar dene.',
    ),
});

/**
 * @param {object} deps
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {ReturnType<typeof import('./osuApi.js').createOsuApi>} [deps.osuApi] Katılımda rank için
 * @param {() => number} [deps.now]
 * @param {import('pino').Logger} [deps.logger]
 */
export function createTournamentService({
  repos,
  osuApi,
  now = Date.now,
  logger = defaultLogger,
  randomToken = () => randomBytes(8).toString('hex'),
}) {
  /**
   * Onay bekleyen iptaller (bellekte; bot yeniden başlarsa onay geçersiz olur ve komut tekrar
   * çalıştırılır). Anahtar butonun customId'sindeki rastgele kimliktir; sebep ve turnuva burada
   * tutulur, butona güvenilmez.
   * @type {Map<string, { guildId: string, actorId: string, tournamentId: number, reason: string, expiresAt: number }>}
   */
  const pendingCancels = new Map();
  const purgeExpired = () => {
    for (const [token, pending] of pendingCancels) {
      if (pending.expiresAt <= now()) pendingCancels.delete(token);
    }
  };

  /**
   * Oyuncunun osu! bilgileri 5 dk'dan eskiyse yeniler (profil önbelleğiyle aynı kural).
   * @param {import('../db/repositories/playerRepository.js').Player} player
   * @param {{ required: boolean, beforeFetch?: () => Promise<unknown> }} options
   *   required: osu! yanıt vermezse katılım reddedilir (rank aralıklı turnuva). Aksi hâlde
   *   kayıtlı son rank kullanılır.
   * @returns {Promise<number | null>} Güncel (veya son kaydedilen) rank
   */
  async function currentRank(player, { required, beforeFetch }) {
    const fresh =
      player.osuSyncedAt && now() - Date.parse(player.osuSyncedAt) < PROFILE_CACHE_TTL_MS;
    if (fresh) return player.osuRank;

    await beforeFetch?.();
    try {
      const profile = await osuApi.getUser(String(player.osuUserId));
      repos.players.updateOsuProfile(player.id, profile, new Date(now()).toISOString());
      return profile.rank;
    } catch (error) {
      if (!(error instanceof OsuApiError)) throw error;
      if (required) throw toUserError(error);
      logger.warn(
        { kind: error.kind, osuUserId: player.osuUserId },
        'osu! rank yenilenemedi, kayıtlı rank kullanılıyor',
      );
      return player.osuRank;
    }
  }

  /**
   * Turnuva açabilir mi: bağlı osu! hesabı ve kişi başı sınır. Form açılmadan önce de çağrılır
   * ki kullanıcı formu doldurduktan sonra reddedilmesin (kesin kontrol transaction'da).
   * @param {string} guildId
   * @param {string} discordId
   * @throws {UserError}
   */
  function assertCanCreate(guildId, discordId) {
    if (!repos.players.findByDiscordId(discordId)?.osuUserId) throw NOT_LINKED_TO_CREATE();
    if (
      repos.tournaments.countActiveByCreator(guildId, discordId) >=
      MAX_ACTIVE_TOURNAMENTS_PER_CREATOR
    ) {
      throw ACTIVE_TOURNAMENT_EXISTS();
    }
  }

  /**
   * Turnuvayı yönetebilir mi (açan kişi veya sunucu yöneticisi). `isAdmin` verilmezse false
   * sayılır: yetki varsayılan olarak verilmez.
   * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
   * @param {string} actorId
   * @param {boolean | undefined} isAdmin
   */
  const assertManager = (tournament, actorId, isAdmin) =>
    requireTournamentManager(tournament, { id: actorId, isAdmin: isAdmin === true });

  return {
    /** Komut katmanı formu açmadan önce çağırır (bkz. assertCanCreate). */
    assertCanCreate,

    /**
     * Formu doğrular, turnuvayı `kayit_acik` durumunda oluşturur ve denetim kaydı yazar.
     * Organizatör rolü yoktur: osu! hesabı bağlı herkes turnuva açabilir; kişi başı en fazla
     * {@link MAX_ACTIVE_TOURNAMENTS_PER_CREATOR} bitmemiş turnuva (spam önleme).
     * @param {{ guildId: string, actorId: string, form: TournamentForm }} input
     * @returns {import('../db/repositories/tournamentRepository.js').Tournament}
     * @throws {UserError} Hesap bağlı değilse, sınır doluysa, form geçersizse veya aynı adla aktif turnuva varsa
     */
    create({ guildId, actorId, form }) {
      assertCanCreate(guildId, actorId);
      const data = validateTournamentForm(form);
      const result = repos.transactions.createTournament(
        guildId,
        { ...data, createdBy: actorId },
        MAX_ACTIVE_TOURNAMENTS_PER_CREATOR,
      );
      if (!result.ok && result.reason === 'aktif_turnuva_var') throw ACTIVE_TOURNAMENT_EXISTS();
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

    /**
     * Oyuncuyu turnuvaya kaydeder. Sıra: hesap bağlı mı → turnuva/durum/kontenjan ön kontrolü
     * (gereksiz osu! isteği olmasın) → rank (aralık varsa zorunlu) → kesin kontrol ve ekleme
     * tek transaction'da (aynı anda basılan butonlar kontenjanı aşamaz, iki kez kayıt olunamaz).
     * @param {object} input
     * @param {string} input.guildId
     * @param {string} input.discordId Katılan kişi (her zaman butona basan / komutu kullanan)
     * @param {number} input.tournamentId
     * @param {() => Promise<unknown>} [input.beforeFetch] osu! isteğinden hemen önce çağrılır
     * @returns {Promise<{ tournament: import('../db/repositories/tournamentRepository.js').Tournament, participantCount: number }>}
     * @throws {UserError}
     */
    async join({ guildId, discordId, tournamentId, beforeFetch }) {
      const player = repos.players.findByDiscordId(discordId);
      if (!player || player.osuUserId === null) {
        throw new UserError(
          'Turnuvaya katılmak için önce osu! hesabını bağlamalısın.',
          'İlk adım: `/hesap bagla` ile osu! hesabını bağla, sonra tekrar katıl.',
        );
      }

      const tournament = repos.tournaments.findById(guildId, tournamentId);
      if (!tournament) throw JOIN_ERRORS.turnuva_yok();
      if (repos.participants.isParticipant(guildId, tournamentId, player.id)) {
        throw JOIN_ERRORS.zaten_kayitli();
      }
      if (tournament.status !== 'kayit_acik') throw JOIN_ERRORS.kayit_kapali();
      if (repos.participants.count(guildId, tournamentId) >= tournament.maxParticipants) {
        throw JOIN_ERRORS.kontenjan_dolu();
      }

      const hasRange = tournament.rankMin !== null && tournament.rankMax !== null;
      const rank = await currentRank(player, { required: hasRange, beforeFetch });
      if (!isRankAllowed(rank, tournament)) {
        const format = (n) => `#${n.toLocaleString('tr-TR')}`;
        const range = `${format(tournament.rankMin)} – ${format(tournament.rankMax)}`;
        throw new UserError(
          Number.isInteger(rank)
            ? `Rank'ın (${format(rank)}) bu turnuvanın aralığında değil (${range}).`
            : `Bu turnuva rank aralığı istiyor (${range}), ama osu! hesabının şu an global rank'ı yok.`,
          "Rank aralığı olmayan veya rank'ına uygun başka bir turnuvaya katılabilirsin.",
        );
      }

      const result = repos.participants.add(
        guildId,
        tournamentId,
        player.id,
        Number.isInteger(rank) ? rank : null,
        new Date(now()).toISOString(),
      );
      if (result !== 'eklendi') throw JOIN_ERRORS[result]();

      return {
        tournament: repos.tournaments.findById(guildId, tournamentId),
        participantCount: repos.participants.count(guildId, tournamentId),
      };
    },

    /**
     * Kaydı kapatır: `kayit_acik → kayit_kapali` + denetim kaydı. Sonrasında kimse katılamaz
     * veya ayrılamaz; turnuva `/turnuva baslat` ile başlatılabilir. Yalnızca turnuvayı açan kişi
     * veya sunucu yöneticisi (`isAdmin`).
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, tournamentId: number }} input
     * @returns {{ tournament: import('../db/repositories/tournamentRepository.js').Tournament, participantCount: number }}
     * @throws {UserError}
     */
    closeRegistration({ guildId, actorId, isAdmin, tournamentId }) {
      const tournament = repos.tournaments.findById(guildId, tournamentId);
      if (!tournament) {
        throw new UserError(
          'Bu turnuva bulunamadı.',
          'Turnuvayı `/turnuva kayit-kapat` listesinden seç.',
        );
      }
      assertManager(tournament, actorId, isAdmin);
      const participantCount = repos.participants.count(guildId, tournamentId);
      const result = canTransition(tournament.status, 'kayit_kapali')
        ? repos.transactions.transitionTournament(guildId, {
            tournamentId,
            from: 'kayit_acik',
            to: 'kayit_kapali',
            actorId,
            action: 'turnuva_kayit_kapat',
            details: { participantCount },
          })
        : { ok: false };
      if (!result.ok) {
        // Güncel durumu oku: başka bir organizatör az önce değiştirmiş olabilir.
        throw cannotCloseError(repos.tournaments.findById(guildId, tournamentId)?.status);
      }
      return {
        tournament: repos.tournaments.findById(guildId, tournamentId),
        participantCount: repos.participants.count(guildId, tournamentId),
      };
    },

    /**
     * Başlatma 1. adım: turnuvanın başlatılabildiğini kontrol eder ve onay ekranı için özet
     * döner. Veritabanında hiçbir şey değişmez; ağaç onayda, o anki katılımcılarla üretilir.
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, tournamentId: number }} input
     * @returns {{ tournament: import('../db/repositories/tournamentRepository.js').Tournament, participantCount: number, rounds: number, byes: number }}
     * @throws {UserError}
     */
    prepareStart({ guildId, actorId, isAdmin, tournamentId }) {
      const tournament = repos.tournaments.findById(guildId, tournamentId);
      if (tournament) assertManager(tournament, actorId, isAdmin);
      if (!tournament || !START_STATUSES.includes(tournament.status)) {
        throw cannotStartError(tournament?.status);
      }
      const participantCount = repos.participants.count(guildId, tournamentId);
      if (participantCount < MIN_START_PARTICIPANTS) throw TOO_FEW_TO_START(participantCount);
      const size = bracketSize(participantCount);
      return {
        tournament,
        participantCount,
        rounds: Math.log2(size),
        byes: size - participantCount,
      };
    },

    /**
     * Başlatma 2. adım: seribaşlarını (sunucu ELO'su) hesaplar, ağacı **bir kez** üretir ve
     * durum + seribaşı + maçlar + denetim kaydını tek transaction'da yazar. Çift basışta ikinci
     * istek durum kontrolünde durur. Yalnızca turnuvayı açan kişi veya sunucu yöneticisi.
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, tournamentId: number }} input
     * @returns {{ tournament: import('../db/repositories/tournamentRepository.js').Tournament, participantCount: number, rounds: number, firstRound: import('../db/repositories/matchRepository.js').MatchDetail[] }}
     * @throws {UserError}
     */
    start({ guildId, actorId, isAdmin, tournamentId }) {
      const tournament = repos.tournaments.findById(guildId, tournamentId);
      if (tournament) assertManager(tournament, actorId, isAdmin);
      if (!tournament || !START_STATUSES.includes(tournament.status)) {
        throw cannotStartError(tournament?.status);
      }
      const candidates = repos.participants.listForSeeding(guildId, tournamentId);
      if (candidates.length < MIN_START_PARTICIPANTS) throw TOO_FEW_TO_START(candidates.length);

      const seeds = seedParticipants(candidates);
      const result = repos.transactions.startTournament(guildId, {
        tournamentId,
        actorId,
        seeds,
        matches: generateBracket(seeds),
        now: new Date(now()).toISOString(),
      });
      if (!result.ok) {
        // Başka bir organizatör az önce başlatmış veya iptal etmiş olabilir.
        throw cannotStartError(repos.tournaments.findById(guildId, tournamentId)?.status);
      }
      return {
        tournament: repos.tournaments.findById(guildId, tournamentId),
        participantCount: candidates.length,
        rounds: Math.log2(bracketSize(candidates.length)),
        firstRound: repos.matches.listByTournament(guildId, tournamentId, 1),
      };
    },

    /**
     * İptal 1. adım: turnuvanın iptal edilebildiğini kontrol eder ve 5 dk geçerli, tek
     * kullanımlık bir onay oluşturur. Veritabanında hiçbir şey değişmez.
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, tournamentId: number, reason: string }} input
     * @returns {{ token: string, tournament: import('../db/repositories/tournamentRepository.js').Tournament, participantCount: number, reason: string, expiresAt: number }}
     * @throws {UserError}
     */
    prepareCancel({ guildId, actorId, isAdmin, tournamentId, reason: rawReason }) {
      const reason = validateCancelReason(rawReason);
      const tournament = repos.tournaments.findById(guildId, tournamentId);
      if (!tournament) {
        throw new UserError(
          'Bu turnuva bulunamadı.',
          'Turnuvayı `/turnuva iptal` listesinden seç.',
        );
      }
      assertManager(tournament, actorId, isAdmin);
      if (!CANCELLABLE_STATUSES.includes(tournament.status)) throw ALREADY_FINISHED();

      purgeExpired();
      // Aynı kişinin aynı turnuva için önceki onayı geçersiz olur (yalnızca son sebep geçerli).
      for (const [key, pending] of pendingCancels) {
        if (pending.actorId === actorId && pending.tournamentId === tournamentId) {
          pendingCancels.delete(key);
        }
      }
      const token = randomToken();
      const expiresAt = now() + CONFIRM_TIMEOUT_MS;
      pendingCancels.set(token, { guildId, actorId, tournamentId, reason, expiresAt });
      return {
        token,
        tournament,
        participantCount: repos.participants.count(guildId, tournamentId),
        reason,
        expiresAt,
      };
    },

    /**
     * İptal 2. adım: onayı tüketir (ikinci basış işlem yapmaz) ve turnuvayı iptal eder.
     * Onayı yalnızca onu oluşturan kişi, aynı sunucuda kullanabilir; yönetim yetkisi onay anında
     * yeniden kontrol edilir (ör. yöneticilik izni bu arada alınmış olabilir).
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, token: string }} input
     * @returns {{ tournament: import('../db/repositories/tournamentRepository.js').Tournament, participantCount: number, reason: string }}
     * @throws {UserError}
     */
    confirmCancel({ guildId, actorId, isAdmin, token }) {
      const pending = pendingCancels.get(token);
      if (!pending || pending.expiresAt <= now()) {
        pendingCancels.delete(token);
        throw CONFIRMATION_GONE();
      }
      if (pending.actorId !== actorId || pending.guildId !== guildId) {
        throw new UserError(
          'Bu onay sana ait değil.',
          'İptal için `/turnuva iptal` komutunu kullan.',
        );
      }
      pendingCancels.delete(token);
      const current = repos.tournaments.findById(guildId, pending.tournamentId);
      if (!current) throw ALREADY_FINISHED();
      assertManager(current, actorId, isAdmin);

      const result = repos.transactions.cancelTournament(guildId, {
        tournamentId: pending.tournamentId,
        actorId,
        reason: pending.reason,
        now: new Date(now()).toISOString(),
      });
      if (!result.ok) throw ALREADY_FINISHED();
      return {
        tournament: repos.tournaments.findById(guildId, pending.tournamentId),
        participantCount: repos.participants.count(guildId, pending.tournamentId),
        reason: pending.reason,
      };
    },

    /**
     * İptalden vazgeçilir: onay silinir. Başkasının onayına dokunulmaz.
     * @param {{ actorId: string, token: string }} input
     * @returns {boolean} false: onay yok, süresi dolmuş veya başkasına ait
     */
    discardCancel({ actorId, token }) {
      const pending = pendingCancels.get(token);
      if (!pending || pending.actorId !== actorId) return false;
      pendingCancels.delete(token);
      return pending.expiresAt > now();
    },

    /**
     * `/turnuva bilgi`: turnuva ve güncel katılımcı sayısı.
     * @param {{ guildId: string, tournamentId: number }} input
     * @returns {{ tournament: import('../db/repositories/tournamentRepository.js').Tournament, participantCount: number }}
     * @throws {UserError} Turnuva bu sunucuda yoksa
     */
    getInfo({ guildId, tournamentId }) {
      const tournament = repos.tournaments.findById(guildId, tournamentId);
      if (!tournament) {
        throw new UserError(
          'Bu turnuva bulunamadı.',
          'Turnuvayı `/turnuva bilgi` listesinden seç.',
        );
      }
      return { tournament, participantCount: repos.participants.count(guildId, tournamentId) };
    },

    /**
     * `/turnuva katilimcilar`: sayfa başına 10 katılımcı. Sayfa numarası son sayfayı aşarsa son
     * sayfa gösterilir (kullanıcı boş sayfa görmez).
     * @param {{ guildId: string, tournamentId: number, page?: number }} input
     * @returns {{ tournament: import('../db/repositories/tournamentRepository.js').Tournament, page: import('../db/pagination.js').Page<import('../db/repositories/participantRepository.js').ParticipantRow> & { pageCount: number } }}
     * @throws {UserError} Turnuva bu sunucuda yoksa
     */
    listParticipants({ guildId, tournamentId, page = 1 }) {
      const tournament = repos.tournaments.findById(guildId, tournamentId);
      if (!tournament) {
        throw new UserError(
          'Bu turnuva bulunamadı.',
          'Turnuvayı `/turnuva katilimcilar` listesinden seç.',
        );
      }
      const total = repos.participants.count(guildId, tournamentId);
      const pageCount = Math.max(1, Math.ceil(total / DEFAULT_PAGE_SIZE));
      const safePage = Math.min(Math.max(Number.isInteger(page) ? page : 1, 1), pageCount);
      const result = repos.participants.listPage(guildId, tournamentId, { page: safePage });
      return { tournament, page: { ...result, pageCount } };
    },

    /**
     * Oyuncuyu turnuvadan çıkarır; yalnızca kayıt açıkken (`kayit_acik`). Kayıt kapandıktan
     * sonra katılımcı listesi kesinleşmiş sayılır. osu! hesabının bağlı olması gerekmez.
     * Durum kontrolü ve silme tek SQL ifadesinde yapılır (arada kayıt kapanırsa silinmez).
     * @param {{ guildId: string, discordId: string, tournamentId: number }} input
     * @returns {{ tournament: import('../db/repositories/tournamentRepository.js').Tournament, participantCount: number }}
     * @throws {UserError}
     */
    leave({ guildId, discordId, tournamentId }) {
      const tournament = repos.tournaments.findById(guildId, tournamentId);
      if (!tournament) {
        throw new UserError(
          'Bu turnuva bulunamadı.',
          'Turnuvayı `/turnuva ayril` listesinden seç.',
        );
      }
      const player = repos.players.findByDiscordId(discordId);
      const removed =
        player !== undefined &&
        repos.participants.remove(guildId, tournamentId, player.id, LEAVE_STATUSES);

      if (!removed) {
        // Neden silinmediğini güncel veriden bul: kayıtlı değil mi, kayıt mı kapandı?
        if (!player || !repos.participants.isParticipant(guildId, tournamentId, player.id)) {
          throw new UserError(
            'Bu turnuvaya kayıtlı değilsin.',
            'Kayıtlı olduğun turnuvaları `/turnuva ayril` listesinde görebilirsin.',
          );
        }
        throw new UserError(
          'Kayıt kapandığı için bu turnuvadan artık ayrılamazsın.',
          'Katılamayacaksan turnuva organizatörüne haber ver.',
        );
      }

      return {
        tournament: repos.tournaments.findById(guildId, tournamentId),
        participantCount: repos.participants.count(guildId, tournamentId),
      };
    },
  };
}
