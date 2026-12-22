/**
 * Eşleştirme kuyruğu (Faz 7). Kuyruk sunucu ve mod bazlıdır ve **bellekte** tutulur: bot yeniden
 * başlarsa boşalır (oyunculara `/eslestir` ve `/kuyruk durum` yanıtlarında söylenir).
 *
 * - Bir kişi aynı anda yalnızca bir kuyrukta olabilir (tüm sunucularda): iki maça birden düşmesin.
 * - Kuyruğa girerken ELO ve son rakipler bir kez okunur ve saklanır. Kuyruktaki oyuncunun bu
 *   sunucuda bitmemiş maçı olamayacağı için bu değerler beklerken değişmez; tarama veritabanını
 *   **okumaz**, yalnızca eşleşme olduğunda tek transaction ile yazar.
 * - Tarama `SCAN_INTERVAL_MS`'de bir çalışır; eşleşen oyuncular kuyruktan çıkarılır ve
 *   `onMatch` (eşleşme duyurusu) çağrılır.
 */
import { UserError } from '../lib/errors.js';
import { logger as defaultLogger } from '../lib/logger.js';
import { findMatches, searchRange } from './matchmaking.js';

export const SCAN_INTERVAL_MS = 5_000;

/** Moda göre bir maç için gereken oyuncu sayısı. */
export const PLAYERS_PER_MATCH = Object.freeze({ '1v1': 2, '2v2': 4 });

/**
 * @typedef {object} QueuedPlayer
 * @property {number} playerId
 * @property {string} discordId
 * @property {string} guildId
 * @property {import('../db/repositories/ratingRepository.js').Mode} mode
 * @property {number} elo Kuyruğa girerkenki ELO (bu moddaki)
 * @property {number} joinedAt ms
 * @property {number[]} lastOpponentIds
 * @property {string | null} channelId Kuyruğa girdiği kanal (duyuru kanalı ayarlı değilse kullanılır)
 */

/**
 * @typedef {object} QueueStatus
 * @property {QueuedPlayer} entry
 * @property {number} waitedMs
 * @property {number} range Şu an kabul edilen ELO farkı
 * @property {number} waitingCount Bu sunucuda aynı modda bekleyen kişi sayısı (kendisi dahil)
 */

/**
 * @typedef {object} MatchEvent
 * @property {string} guildId
 * @property {number} matchId
 * @property {import('../db/repositories/ratingRepository.js').Mode} mode
 * @property {QueuedPlayer[]} players Eşleşen oyuncular (kuyruk kayıtları)
 */

/** @returns {UserError} */
const notLinked = () =>
  new UserError(
    'Kuyruğa girmek için önce osu! hesabını bağlamalısın.',
    'İlk adım: `/hesap bagla` ile osu! hesabını bağla.',
  );

/** @returns {UserError} */
export const notInQueue = () =>
  new UserError(
    'Şu an kuyrukta değilsin.',
    'Kuyruğa girmek için `/eslestir` yaz. (Bot yeniden başlatıldıysa kuyruk boşalmış olabilir.)',
  );

/**
 * @param {object} deps
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {(event: MatchEvent) => Promise<void> | void} [deps.onMatch] Eşleşme duyurusu
 * @param {() => number} [deps.now]
 * @param {import('pino').Logger} [deps.logger]
 */
export function createQueueService({ repos, onMatch, now = Date.now, logger = defaultLogger }) {
  /** guildId → mode → playerId → kayıt */
  const queues = new Map();
  /** discordId → kayıt (bir kişi tek kuyrukta) */
  const byDiscordId = new Map();
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  /**
   * @param {string} guildId
   * @param {string} mode
   * @returns {Map<number, QueuedPlayer>}
   */
  function queueOf(guildId, mode) {
    let guild = queues.get(guildId);
    if (!guild) queues.set(guildId, (guild = new Map()));
    let queue = guild.get(mode);
    if (!queue) guild.set(mode, (queue = new Map()));
    return queue;
  }

  /** @param {QueuedPlayer} entry */
  function remove(entry) {
    queueOf(entry.guildId, entry.mode).delete(entry.playerId);
    byDiscordId.delete(entry.discordId);
  }

  /** @param {QueuedPlayer} entry @returns {QueueStatus} */
  function statusOf(entry) {
    const waitedMs = Math.max(0, now() - entry.joinedAt);
    return {
      entry,
      waitedMs,
      range: searchRange(waitedMs),
      waitingCount: queueOf(entry.guildId, entry.mode).size,
    };
  }

  /**
   * Eşleşme kaydı başarısız olduysa (oyuncu arada hesabını kaldırdı veya başka yoldan maça
   * girdi) artık uygun olmayanları kuyruktan çıkarır; diğerleri beklemeye devam eder.
   * @param {QueuedPlayer[]} players
   */
  function dropIneligible(players) {
    for (const entry of players) {
      const player = repos.players.findById(entry.playerId);
      if (
        !player ||
        player.osuUserId === null ||
        repos.rankedMatches.findActiveOfPlayer(entry.guildId, entry.playerId)
      ) {
        remove(entry);
        logger.info(
          { guildId: entry.guildId, playerId: entry.playerId },
          'Uygun olmayan oyuncu kuyruktan çıkarıldı',
        );
      }
    }
  }

  /**
   * @param {MatchEvent} event
   */
  async function notify(event) {
    try {
      await onMatch?.(event);
    } catch (error) {
      logger.error(
        { err: error, guildId: event.guildId, matchId: event.matchId },
        'Eşleşme duyurusu gönderilemedi',
      );
    }
  }

  return {
    /**
     * Kuyruğa girer.
     * @param {object} input
     * @param {string} input.guildId
     * @param {string} input.discordId
     * @param {import('../db/repositories/ratingRepository.js').Mode} input.mode
     * @param {string | null} [input.channelId]
     * @returns {QueueStatus}
     * @throws {UserError} Hesap bağlı değil, zaten kuyrukta veya bitmemiş maçı var
     */
    join({ guildId, discordId, mode, channelId = null }) {
      if (!(mode in PLAYERS_PER_MATCH)) throw new Error(`Geçersiz mod: "${mode}"`);
      const existing = byDiscordId.get(discordId);
      if (existing) {
        throw new UserError(
          existing.guildId === guildId
            ? `Zaten **${existing.mode}** kuyruğundasın.`
            : 'Başka bir sunucuda kuyruktasın.',
          'Önce `/kuyruk ayril` ile kuyruktan çık; durumunu `/kuyruk durum` ile görebilirsin.',
        );
      }
      const player = repos.players.findByDiscordId(discordId);
      if (!player || player.osuUserId === null) throw notLinked();
      if (repos.rankedMatches.findActiveOfPlayer(guildId, player.id)) {
        throw new UserError(
          'Bitmemiş bir maçın var; maçtayken kuyruğa giremezsin.',
          'Maçın bitince sonucu `/mac sonuc` ile bildir (oynanmayacaksa iki takım `/mac iptal` ile iptal eder), sonra tekrar `/eslestir` yaz.',
        );
      }

      /** @type {QueuedPlayer} */
      const entry = {
        playerId: player.id,
        discordId,
        guildId,
        mode,
        elo: repos.ratings.current(guildId, player.id, mode).elo,
        joinedAt: now(),
        lastOpponentIds: repos.rankedMatches.lastOpponentIds(guildId, player.id, mode),
        channelId,
      };
      queueOf(guildId, mode).set(player.id, entry);
      byDiscordId.set(discordId, entry);
      return statusOf(entry);
    },

    /**
     * Kişinin kendisini kuyruktan çıkarır (yalnızca kendisi için; başkası çıkaramaz).
     * @param {{ discordId: string }} input
     * @returns {QueuedPlayer}
     * @throws {UserError} Kuyrukta değilse
     */
    leave({ discordId }) {
      const entry = byDiscordId.get(discordId);
      if (!entry) throw notInQueue();
      remove(entry);
      return entry;
    },

    /**
     * @param {{ discordId: string }} input
     * @returns {QueueStatus | null} Kuyrukta değilse null
     */
    status({ discordId }) {
      const entry = byDiscordId.get(discordId);
      return entry ? statusOf(entry) : null;
    },

    /**
     * Sunucuda moda göre bekleyen kişi sayısı.
     * @param {string} guildId
     * @returns {Record<'1v1' | '2v2', number>}
     */
    counts(guildId) {
      return { '1v1': queueOf(guildId, '1v1').size, '2v2': queueOf(guildId, '2v2').size };
    },

    /**
     * Tüm kuyrukları bir kez tarar; bulunan her eşleşmeyi kaydeder ve duyurur.
     * @returns {Promise<MatchEvent[]>} Bu taramada kurulan maçlar
     */
    async scan() {
      const at = now();
      /** @type {MatchEvent[]} */
      const events = [];
      for (const [guildId, modes] of queues) {
        for (const [mode, queue] of modes) {
          if (queue.size < PLAYERS_PER_MATCH[mode]) continue;
          for (const proposal of findMatches(mode, [...queue.values()], at)) {
            const players = proposal.teams.flat().map((id) => queue.get(id));
            const result = repos.transactions.createRankedMatch(guildId, {
              mode,
              teams: proposal.teams,
              now: new Date(at).toISOString(),
            });
            if (!result.ok) {
              dropIneligible(players);
              continue;
            }
            players.forEach(remove);
            logger.info(
              { guildId, mode, matchId: result.matchId, eloGap: proposal.eloGap },
              'Eşleşme kuruldu',
            );
            events.push({ guildId, matchId: result.matchId, mode, players });
          }
        }
      }
      // Duyurular yazmalardan sonra; biri başarısız olsa da diğerleri gider.
      for (const event of events) await notify(event);
      return events;
    },

    /** Periyodik taramayı başlatır (bot açılınca bir kez). */
    start() {
      if (timer) return;
      timer = setInterval(() => {
        this.scan().catch((error) => logger.error({ err: error }, 'Kuyruk taraması başarısız'));
      }, SCAN_INTERVAL_MS);
      timer.unref?.();
    },

    /** Taramayı durdurur (kapanışta ve testlerde). */
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
