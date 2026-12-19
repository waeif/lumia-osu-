/**
 * osu! hesap bağlama iş kuralları (docs/tasarim-kararlari.md §1).
 *
 * Akış: `startLink` kod üretir → oyuncu kodu osu! profilindeki Konum alanına yazar →
 * `verifyLink` profili osu! API'den TAZE okur, kod varsa hesabı bağlar.
 *
 * Kurallar: kod 10 dk geçerli · oyuncu başına tek bekleyen kod · en fazla 5 başarısız deneme ·
 * denemeler arası 10 sn · kod yalnızca onu alan Discord kullanıcısı için geçerli ·
 * başka Discord hesabına bağlı osu! hesabı için kod hiç üretilmez · kod günlüğe yazılmaz.
 */
import { randomInt as cryptoRandomInt } from 'node:crypto';
import { UserError } from '../lib/errors.js';
import { parseUserInput } from './osuApi.js';
import { toUserError } from './osuErrors.js';

export const VERIFY_CODE_PREFIX = 'LUMIA-';
/** Karışan karakterler yok: 0 O 1 I L. */
export const VERIFY_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const VERIFY_CODE_LENGTH = 6;
export const VERIFY_TTL_MS = 10 * 60_000;
export const MAX_VERIFY_ATTEMPTS = 5;
export const VERIFY_COOLDOWN_MS = 10_000;

/** osu! profil ayarları (Konum alanı burada). */
export const OSU_SETTINGS_URL = 'https://osu.ppy.sh/home/account/edit';

/**
 * `LUMIA-` + 6 rastgele karakter (kriptografik rastgelelik).
 * @param {(max: number) => number} [randomInt] Testlerde sabit değer verilir
 * @returns {string}
 */
export function generateVerifyCode(randomInt = (max) => cryptoRandomInt(max)) {
  let code = VERIFY_CODE_PREFIX;
  for (let i = 0; i < VERIFY_CODE_LENGTH; i++) {
    code += VERIFY_CODE_ALPHABET[randomInt(VERIFY_CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Kod profilin Konum alanında (yedek: İlgi alanları) geçiyor mu?
 * Büyük/küçük harf duyarsız; baştaki/sondaki boşluklar önemsiz.
 * @param {{ location: string | null, interests: string | null }} profile
 * @param {string} code
 * @returns {boolean}
 */
export function profileHasCode(profile, code) {
  const wanted = code.trim().toUpperCase();
  return [profile.location, profile.interests].some(
    (field) => typeof field === 'string' && field.trim().toUpperCase().includes(wanted),
  );
}

/**
 * @typedef {object} AccountServiceDeps
 * @property {import('../db/index.js').Repositories} repos
 * @property {ReturnType<typeof import('./osuApi.js').createOsuApi>} osuApi
 * @property {() => number} [now] Şu anki zaman (ms); testlerde sahte saat
 * @property {(max: number) => number} [randomInt]
 */

/**
 * @param {AccountServiceDeps} deps
 */
export function createAccountService({ repos, osuApi, now = Date.now, randomInt }) {
  /**
   * Son doğrulama denemesinin zamanı (Discord ID → ms). Yalnızca bellekte: bot yeniden
   * başlarsa sıfırlanır, bu kabul edilebilir (amaç osu! API'yi seri tıklamadan korumak).
   * @type {Map<string, number>}
   */
  const lastAttemptAt = new Map();

  /** Süresi geçmiş bekleme kayıtlarını siler (Map sınırsız büyümesin). */
  function pruneCooldowns(nowMs) {
    for (const [discordId, at] of lastAttemptAt) {
      if (nowMs - at >= VERIFY_COOLDOWN_MS) lastAttemptAt.delete(discordId);
    }
  }

  /** @param {Promise<any>} promise @param {string} [userInput] */
  async function callOsu(promise, userInput) {
    try {
      return await promise;
    } catch (error) {
      throw toUserError(error, { userInput });
    }
  }

  const alreadyLinked = (player) =>
    new UserError(
      `osu! hesabın zaten bağlı: **${player.osuUsername}**.`,
      'Başka bir hesap bağlamak istiyorsan önce bağlantıyı kaldır → `/hesap kaldir`',
    );
  const linkedElsewhere = () =>
    new UserError(
      'Bu osu! hesabı başka bir Discord hesabına bağlı.',
      'Hesap senin ise önce diğer Discord hesabından `/hesap kaldir` ile bağlantıyı kaldır.',
    );
  const notLinked = () =>
    new UserError(
      'Bağlı bir osu! hesabın yok.',
      'Hesap bağlamak için `/hesap bagla` komutunu kullan.',
    );
  const ongoingTournament = () =>
    new UserError(
      'Devam eden bir turnuvada oyuncu olduğun için osu! bağlantın kaldırılamaz.',
      'Turnuvan bittikten sonra tekrar dene.',
    );
  const noPendingCode = () =>
    new UserError(
      'Bekleyen bir doğrulama kodun yok.',
      'Önce `/hesap bagla` ile osu! kullanıcı adını girip kod al.',
    );

  return {
    /**
     * Doğrulama kodu üretir (önceki kodu geçersiz kılar).
     * @param {{ discordId: string, userInput: string }} input
     * @returns {Promise<{ profile: import('./osuApi.js').OsuUserProfile, code: string, expiresAt: Date }>}
     * @throws {UserError}
     */
    async startLink({ discordId, userInput }) {
      const parsed = parseUserInput(userInput);
      if (!parsed) {
        throw new UserError(
          '`osu_kullanici` parametresi geçersiz.',
          'osu! kullanıcı adını (2–32 karakter; harf, rakam, boşluk, - _ [ ]) veya sayısal ID gir.',
        );
      }

      const player = repos.players.getOrCreate(discordId);
      if (player.osuUserId !== null) throw alreadyLinked(player);

      const profile = await callOsu(osuApi.getUser(parsed.value), parsed.value);

      const owner = repos.players.findByOsuUserId(profile.osuUserId);
      if (owner && owner.discordId !== discordId) throw linkedElsewhere();

      const code = generateVerifyCode(randomInt);
      const expiresAt = new Date(now() + VERIFY_TTL_MS);
      repos.players.setVerification(player.id, {
        code,
        osuUserId: profile.osuUserId,
        expiresAt: expiresAt.toISOString(),
      });
      lastAttemptAt.delete(discordId);
      return { profile, code, expiresAt };
    },

    /**
     * Profildeki kodu kontrol eder; varsa hesabı bağlar.
     * @param {{ discordId: string }} input
     * @returns {Promise<{ profile: import('./osuApi.js').OsuUserProfile }>}
     * @throws {UserError}
     */
    async verifyLink({ discordId }) {
      const player = repos.players.findByDiscordId(discordId);
      if (player && player.osuUserId !== null) throw alreadyLinked(player);
      if (!player?.verifyCode) throw noPendingCode();

      const nowMs = now();
      if (Date.parse(player.verifyExpiresAt) <= nowMs) {
        repos.players.clearVerification(player.id);
        throw new UserError(
          'Doğrulama kodunun süresi doldu (kodlar 10 dakika geçerlidir).',
          '`/hesap bagla` ile yeni kod al; konum alanındaki eski kodu yenisiyle değiştir.',
        );
      }
      if (player.verifyAttempts >= MAX_VERIFY_ATTEMPTS) {
        repos.players.clearVerification(player.id);
        throw new UserError(
          'Çok fazla başarısız deneme yapıldı, kod iptal edildi.',
          '`/hesap bagla` ile yeni kod al.',
        );
      }

      pruneCooldowns(nowMs);
      const last = lastAttemptAt.get(discordId);
      if (last !== undefined) {
        const waitSeconds = Math.ceil((VERIFY_COOLDOWN_MS - (nowMs - last)) / 1000);
        throw new UserError(
          'Çok hızlı denedin.',
          `${waitSeconds} saniye bekleyip tekrar dene (osu! profil değişikliği de birkaç saniye sürebilir).`,
        );
      }
      lastAttemptAt.set(discordId, nowMs);

      // Önbellek atlanır: oyuncu kodu az önce yazmış olabilir.
      const profile = await callOsu(
        osuApi.getUser(String(player.verifyOsuUserId), { fresh: true }),
      );

      if (!profileHasCode(profile, player.verifyCode)) {
        const attempts = repos.players.incrementVerifyAttempts(player.id) ?? MAX_VERIFY_ATTEMPTS;
        const remaining = MAX_VERIFY_ATTEMPTS - attempts;
        if (remaining <= 0) {
          repos.players.clearVerification(player.id);
          throw new UserError(
            'Kod osu! profilinde bulunamadı ve deneme hakkın bitti.',
            '`/hesap bagla` ile yeni kod al.',
          );
        }
        throw new UserError(
          'Kod osu! profilinin **Konum** alanında bulunamadı.',
          `Kodu Konum alanına yazıp **kaydettiğinden** emin ol, sonra tekrar dene (kalan hak: ${remaining}).`,
        );
      }

      const result = repos.transactions.linkAccount({
        playerId: player.id,
        profile,
        now: new Date(nowMs).toISOString(),
      });
      if (!result.ok) {
        if (result.reason === 'osu_hesabi_bagli') {
          repos.players.clearVerification(player.id);
          throw linkedElsewhere();
        }
        // dogrulama_degisti / zaten_bagli: arada başka bir komut çalıştı.
        throw new UserError(
          'Doğrulama bu sırada değişti.',
          '`/hesap bagla` ile yeni kod alıp tekrar dene.',
        );
      }
      lastAttemptAt.delete(discordId);
      return { profile };
    },

    /**
     * Kaldırma onayı göstermeden önceki kontrol (onayda yeniden kontrol edilir).
     * @param {{ discordId: string }} input
     * @returns {{ osuUsername: string, unstartedCount: number }} unstartedCount: kaydı silinecek
     *   başlamamış turnuva sayısı (tüm sunucularda; yalnızca sayı gösterilir)
     * @throws {UserError}
     */
    prepareUnlink({ discordId }) {
      const player = repos.players.findByDiscordId(discordId);
      if (!player || player.osuUserId === null) throw notLinked();
      if (repos.participants.countOngoingTournamentsOfPlayer(player.id) > 0) {
        throw ongoingTournament();
      }
      return {
        osuUsername: player.osuUsername,
        unstartedCount: repos.participants.listUnstartedOfPlayer(player.id).length,
      };
    },

    /**
     * osu! bağlantısını kaldırır (ELO ve maç geçmişi korunur); başlamamış turnuvalardaki
     * kayıtlar silinir. `leftTournaments` duyuruların güncellenmesi içindir.
     * @param {{ discordId: string }} input
     * @returns {{ osuUsername: string, leftTournaments: { tournament: import('../db/repositories/tournamentRepository.js').Tournament, participantCount: number }[] }}
     * @throws {UserError}
     */
    unlink({ discordId }) {
      const player = repos.players.findByDiscordId(discordId);
      if (!player) throw notLinked();
      const result = repos.transactions.unlinkAccount({ playerId: player.id });
      if (!result.ok) {
        throw result.reason === 'devam_eden_turnuva' ? ongoingTournament() : notLinked();
      }
      const leftTournaments = result.removedFrom.map(({ guildId, tournamentId }) => ({
        tournament: repos.tournaments.findById(guildId, tournamentId),
        participantCount: repos.participants.count(guildId, tournamentId),
      }));
      return { osuUsername: result.osuUsername, leftTournaments };
    },
  };
}
