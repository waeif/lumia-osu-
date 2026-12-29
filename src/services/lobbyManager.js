/**
 * Lobi yöneticisi (Faz 8): eşleşen maçlar için osu! lobilerini açar ve saf durum makinesinin
 * (`lobbyMachine.step`) eylemlerini uygular — IRC'ye yazma, zamanlayıcı, veritabanı, Discord.
 *
 * - Aynı anda en fazla `maxLobbies` lobi (OSU_IRC_MAX_LOBBIES, varsayılan 4); fazlası sırada bekler.
 * - Sonuç yalnızca lobiden gelir (Faz 9). osu! bağlantısı yoksa, lobi açılamazsa veya bağlantı
 *   lobi sürerken koparsa maç **iptal** edilir (ELO değişmez); `/eslestir` bu durumda hiç maç
 *   kurdurmaz (`readiness`).
 * - Maç Discord'dan bitince (`/mac iptal`, 24 saat) `matchEnded` lobiyi kapatır.
 * - Lobide yalnızca maçtaki kaptanların komutları sayılır (kural durum makinesinde).
 */
import { SYSTEM_ACTOR } from '../db/rankedTransactions.js';
import { UserError } from '../lib/errors.js';
import { logger as defaultLogger } from '../lib/logger.js';
import { createLobbyState, lobbyTitle, step } from './lobbyMachine.js';

/**
 * Discord'daki canlı maç mesajı için lobi görünümü.
 * @typedef {object} LobbyView
 * @property {'sirada' | 'olusturuluyor' | import('./lobbyMachine.js').LobbyPhase} phase
 * @property {number | null} lobbyId
 * @property {number[]} joinedPlayerIds
 * @property {{ name: string, elo: number } | null} pool
 * @property {{ name: string, elo: number }[]} choices
 * @property {{ 1: number | null, 2: number | null }} rolls
 * @property {1 | 2 | null} firstPickTeam
 * @property {{ team: 1 | 2, slot: string | null }[]} bans
 * @property {import('./lobbyMachine.js').PlayedMap[]} played
 * @property {{ 1: number, 2: number }} score
 * @property {1 | 2 | null} turn Ban/pick sırası
 * @property {string | null} currentSlot Oynanan/bekleyen map
 * @property {number | null} queuePosition Sıradaysa kaçıncı
 */

/** Lobisiz kalan maçın iptal nedenleri (maç kaydına ve Discord'a yazılır). */
export const LOBBY_CANCEL_REASONS = Object.freeze({
  unavailable: 'Lumia osu!’ya bağlı değildi; lobi açılamadı.',
  createFailed: 'osu! lobisi açılamadı.',
  disconnected: 'Lumia’nın osu! bağlantısı maç sırasında koptu.',
  internal: 'Lumia’da beklenmeyen bir hata oluştu.',
});

/** Açılışta bu kadar geriye bakılıp önceki çalışmadan kalan lobiler kapatılır. */
export const LEFTOVER_WINDOW_MS = 24 * 60 * 60_000;
export const LEFTOVER_LIMIT = 10;

/** `/eslestir` reddi: osu! bağlantısı yok. */
export const notConnectedError = () =>
  new UserError(
    'Lumia şu an osu!’ya bağlı değil; maçlar osu! lobisinde oynandığı için eşleşme yapılamıyor.',
    'Birazdan tekrar dene. Sürerse bot sahibine haber ver (osu! IRC ayarları).',
  );

/**
 * @param {object} deps
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {ReturnType<typeof import('./rankedMatchService.js').createRankedMatchService>} deps.ranked
 * @param {import('./banchoTransport.js').LobbyTransport} deps.transport
 * @param {number} deps.maxLobbies
 * @param {(guildId: string, matchId: number, view: LobbyView) => Promise<void> | void} [deps.publish]
 *   Discord'daki maç mesajını günceller
 * @param {() => number} [deps.random]
 * @param {import('pino').Logger} [deps.logger]
 */
export function createLobbyManager({
  repos,
  ranked,
  transport,
  maxLobbies,
  publish = () => {},
  random = Math.random,
  logger = defaultLogger,
}) {
  /**
   * @typedef {object} Lobby
   * @property {string} guildId
   * @property {import('./lobbyMachine.js').LobbyState} state
   * @property {string | null} channel
   * @property {ReturnType<typeof setTimeout> | null} timer Aşama zamanlayıcısı
   * @property {ReturnType<typeof setTimeout> | null} leaveTimer Lobiden çıkan oyuncu
   */
  /** @type {Map<number, Lobby>} matchId → açık (veya açılmakta olan) lobi */
  const active = new Map();
  /** @type {Map<number, number>} osu! lobi ID → matchId */
  const byLobbyId = new Map();
  /** @type {{ guildId: string, matchId: number }[]} slot bekleyen maçlar */
  const waiting = [];

  /** @param {Lobby} lobby @returns {LobbyView} */
  function viewOf(lobby) {
    const { state } = lobby;
    return {
      phase: state.phase,
      lobbyId: state.lobbyId,
      joinedPlayerIds: state.players.filter((p) => p.joined).map((p) => p.playerId),
      pool: state.pool && { name: state.pool.name, elo: state.pool.elo },
      choices: state.choices.map(({ name, elo }) => ({ name, elo })),
      rolls: { ...state.rolls },
      firstPickTeam: state.firstPickTeam,
      bans: state.bans.map((b) => ({ ...b })),
      played: state.played.map((p) => ({ ...p, totals: { ...p.totals } })),
      score: { ...state.score },
      turn: state.turn,
      currentSlot: state.current?.slot ?? null,
      queuePosition: null,
    };
  }

  /** Bilgi mesajı hatası botu durdurmaz. */
  async function safePublish(guildId, matchId, view) {
    try {
      await publish(guildId, matchId, view);
    } catch (error) {
      logger.warn({ err: error, guildId, matchId }, 'Maç mesajı güncellenemedi');
    }
  }

  /** Lobisi olmayan maçın görünümü. @returns {LobbyView} */
  const emptyView = (phase, extra = {}) => ({
    phase,
    lobbyId: null,
    joinedPlayerIds: [],
    pool: null,
    choices: [],
    rolls: { 1: null, 2: null },
    firstPickTeam: null,
    bans: [],
    played: [],
    score: { 1: 0, 2: 0 },
    turn: null,
    currentSlot: null,
    queuePosition: null,
    ...extra,
  });

  /** Lobisiz kalan maç iptal edilir (ELO değişmez); Discord mesajı iptali gösterir. */
  function cancelWithoutLobby(guildId, matchId, reason) {
    try {
      ranked.cancelBySystem({ guildId, matchId, reason });
    } catch (error) {
      logger.info({ err: error, guildId, matchId }, 'Maç iptal edilemedi');
    }
    void safePublish(guildId, matchId, emptyView('bitti'));
  }

  /** Lobiyi listeden çıkarır ve sıradaki maça yer açar. */
  function release(matchId) {
    const lobby = active.get(matchId);
    if (!lobby) return;
    clearTimeout(lobby.timer);
    clearTimeout(lobby.leaveTimer);
    active.delete(matchId);
    if (lobby.state.lobbyId !== null) byLobbyId.delete(lobby.state.lobbyId);
    startWaiting();
  }

  /**
   * Beklenmeyen hata yalnızca o maçı etkiler: lobi kapanır, maç iptal edilir (ELO değişmez);
   * bot ve diğer lobiler çalışmaya devam eder.
   */
  function failLobby(guildId, matchId, error) {
    logger.error({ err: error, guildId, matchId }, 'Lobi hatası: maç iptal ediliyor');
    const channel = active.get(matchId)?.channel;
    if (channel) transport.closeLobby(channel);
    release(matchId);
    cancelWithoutLobby(guildId, matchId, LOBBY_CANCEL_REASONS.internal);
  }

  /**
   * Olayı işler (IRC mesajı veya zamanlayıcı).
   * @param {number} matchId
   * @param {import('./lobbyMachine.js').LobbyEvent} event
   */
  function dispatch(matchId, event) {
    const lobby = active.get(matchId);
    if (!lobby) return;
    try {
      applyEvent(lobby, matchId, event);
    } catch (error) {
      failLobby(lobby.guildId, matchId, error);
    }
  }

  /**
   * Durum makinesinin eylemlerini uygular.
   * @param {Lobby} lobby
   * @param {number} matchId
   * @param {import('./lobbyMachine.js').LobbyEvent} event
   */
  function applyEvent(lobby, matchId, event) {
    const { state, actions } = step(lobby.state, event, random);
    lobby.state = state;
    const { guildId } = lobby;
    let shouldPublish = false;
    let shouldRelease = false;
    for (const action of actions) {
      switch (action.type) {
        case 'say':
          if (lobby.channel) transport.say(lobby.channel, action.text);
          break;
        case 'timer': {
          const field = action.kind === 'leave' ? 'leaveTimer' : 'timer';
          clearTimeout(lobby[field]);
          lobby[field] = setTimeout(
            () => dispatch(matchId, { type: 'timeout', token: action.token, kind: action.kind }),
            action.ms,
          );
          lobby[field].unref?.();
          break;
        }
        case 'persistLobby':
          repos.rankedMatches.setLobby(guildId, matchId, action.lobbyId);
          break;
        case 'persistPool':
          repos.rankedMatches.setPool(guildId, matchId, action.poolId);
          break;
        case 'persistRolls':
          repos.rankedMatches.setRolls(guildId, matchId, {
            team1Roll: action.team1Roll,
            team2Roll: action.team2Roll,
            firstPickTeam: action.firstPickTeam,
          });
          break;
        case 'forfeit':
          try {
            ranked.forfeit({ guildId, matchId, winnerTeam: action.winnerTeam });
          } catch (error) {
            // Maç bu arada Discord'dan bitmiş olabilir; lobi yine kapanır.
            logger.info({ err: error, guildId, matchId }, 'Hükmen sonuç yazılamadı');
          }
          break;
        case 'complete':
          try {
            ranked.complete({
              guildId,
              matchId,
              team1Score: action.team1Score,
              team2Score: action.team2Score,
              actorId: SYSTEM_ACTOR,
              resultType: 'skor',
            });
          } catch (error) {
            // Maç bu arada Discord'dan iptal edilmiş olabilir; lobi yine kapanır.
            logger.warn({ err: error, guildId, matchId }, 'Maç sonucu yazılamadı');
          }
          break;
        case 'cancel':
          try {
            ranked.cancelBySystem({ guildId, matchId, reason: action.reason });
          } catch (error) {
            logger.info({ err: error, guildId, matchId }, 'Maç iptal edilemedi');
          }
          break;
        case 'close':
          if (lobby.channel) transport.closeLobby(lobby.channel);
          shouldRelease = true;
          break;
        case 'release':
          shouldRelease = true;
          break;
        case 'publish':
          shouldPublish = true;
          break;
        default:
      }
    }
    if (shouldPublish) void safePublish(guildId, matchId, viewOf(lobby));
    if (shouldRelease) release(matchId);
  }

  /** @param {string} guildId @param {number} matchId */
  async function open(guildId, matchId) {
    const match = repos.rankedMatches.findById(guildId, matchId);
    if (!match || (match.status !== 'lobi_bekliyor' && match.status !== 'devam_ediyor')) return;
    if (!transport.isAvailable()) {
      cancelWithoutLobby(guildId, matchId, LOBBY_CANCEL_REASONS.unavailable);
      return;
    }
    /** @type {Lobby} */
    const lobby = {
      guildId,
      state: createLobbyState({
        match,
        pools: repos.mapPools.listForMatching(guildId),
        loadMaps: (poolId) =>
          (repos.mapPools.findById(guildId, poolId)?.maps ?? []).map(
            ({ slot, beatmapId, artist, title, version }) => ({
              slot,
              beatmapId,
              artist,
              title,
              version,
            }),
          ),
      }),
      channel: null,
      timer: null,
      leaveTimer: null,
    };
    active.set(matchId, lobby);
    void safePublish(guildId, matchId, viewOf(lobby));
    try {
      const { lobbyId, channel } = await transport.createLobby(lobbyTitle(lobby.state));
      if (active.get(matchId) !== lobby) {
        // Lobi açılırken maç Discord'dan bitti: açılan lobiyi hemen kapat.
        transport.closeLobby(channel);
        return;
      }
      lobby.channel = channel;
      byLobbyId.set(lobbyId, matchId);
      logger.info({ guildId, matchId, lobbyId }, 'osu! lobisi açıldı');
      dispatch(matchId, { type: 'created', lobbyId });
    } catch (error) {
      logger.warn({ err: error, guildId, matchId }, 'osu! lobisi açılamadı');
      if (active.get(matchId) === lobby) {
        release(matchId);
        cancelWithoutLobby(guildId, matchId, LOBBY_CANCEL_REASONS.createFailed);
      }
    }
  }

  /** `open`, beklenmeyen hatada maçı iptal eder (yakalanmamış Promise hatası kalmaz). */
  function openSafely(guildId, matchId) {
    open(guildId, matchId).catch((error) => failLobby(guildId, matchId, error));
  }

  /** Boş slot varsa sıradaki maçların lobisini açar. */
  function startWaiting() {
    while (active.size < maxLobbies && waiting.length > 0) {
      const next = waiting.shift();
      openSafely(next.guildId, next.matchId);
    }
    waiting.forEach((w, i) => publishQueued(w.guildId, w.matchId, i + 1));
  }

  function publishQueued(guildId, matchId, position) {
    void safePublish(guildId, matchId, emptyView('sirada', { queuePosition: position }));
  }

  transport.onLobbyEvent((lobbyId, event) => {
    const matchId = byLobbyId.get(lobbyId);
    if (matchId !== undefined) dispatch(matchId, event);
  });

  // Bağlantı koptu: olaylar (skor, katılma) kaçırılabileceği için kimse hükmen kaybetmez; lobideki
  // ve sıradaki tüm maçlar iptal edilir (ELO değişmez). Oyuncular yeniden /eslestir yazabilir.
  transport.onDisconnect(() => {
    const affected = [...active.entries()].map(([matchId, lobby]) => ({
      matchId,
      guildId: lobby.guildId,
      channel: lobby.channel,
    }));
    const queued = waiting.splice(0);
    for (const { matchId } of affected) {
      const lobby = active.get(matchId);
      clearTimeout(lobby?.timer);
      clearTimeout(lobby?.leaveTimer);
      active.delete(matchId);
      if (lobby && lobby.state.lobbyId !== null) byLobbyId.delete(lobby.state.lobbyId);
    }
    for (const { guildId, matchId, channel } of affected) {
      if (channel) transport.closeLobby(channel); // yeniden bağlanınca gönderilir
      cancelWithoutLobby(guildId, matchId, LOBBY_CANCEL_REASONS.disconnected);
    }
    for (const { guildId, matchId } of queued) {
      cancelWithoutLobby(guildId, matchId, LOBBY_CANCEL_REASONS.disconnected);
    }
    if (affected.length + queued.length > 0) {
      logger.warn(
        { lobbies: affected.length, queued: queued.length },
        'osu! bağlantısı koptu, lobideki maçlar iptal edildi',
      );
    }
  });

  return {
    /**
     * `/eslestir` öncesi: maç oynanabilir mi? osu! bağlantısı ve sunucuda havuz gerekir.
     * @param {string} guildId
     * @returns {UserError | null} Engel yoksa null
     */
    readiness(guildId) {
      if (!transport.isAvailable()) return notConnectedError();
      if (repos.mapPools.listForMatching(guildId).length === 0) {
        return new UserError(
          'Bu sunucuda henüz map havuzu yok; maçta ban/pick için havuz gerekiyor.',
          'Bir yönetici `/havuz ekle` ile havuz eklemeli.',
        );
      }
      return null;
    },

    /**
     * Kuyruk eşleşme kurunca çağrılır (duyurudan sonra).
     * @param {{ guildId: string, matchId: number }} event
     */
    enqueue({ guildId, matchId }) {
      if (active.has(matchId) || waiting.some((w) => w.matchId === matchId)) return;
      if (!transport.isAvailable()) {
        cancelWithoutLobby(guildId, matchId, LOBBY_CANCEL_REASONS.unavailable);
        return;
      }
      if (active.size < maxLobbies) {
        openSafely(guildId, matchId);
        return;
      }
      waiting.push({ guildId, matchId });
      publishQueued(guildId, matchId, waiting.length);
    },

    /**
     * Maç Discord'dan bitti (sonuç onaylandı, iptal, zaman aşımı): lobi kapatılır, slot boşalır.
     * @param {string} guildId
     * @param {number} matchId
     */
    matchEnded(guildId, matchId) {
      const index = waiting.findIndex((w) => w.matchId === matchId && w.guildId === guildId);
      if (index !== -1) waiting.splice(index, 1);
      const lobby = active.get(matchId);
      if (!lobby || lobby.guildId !== guildId) return;
      if (lobby.channel) transport.closeLobby(lobby.channel);
      release(matchId);
    },

    /** Açık lobi ve sırada bekleyen maç sayısı. */
    counts() {
      return { active: active.size, waiting: waiting.length };
    },

    /**
     * Maçın güncel lobi görünümü (yoksa null).
     * @param {number} matchId
     * @returns {LobbyView | null}
     */
    view(matchId) {
      const lobby = active.get(matchId);
      return lobby ? viewOf(lobby) : null;
    },

    /**
     * Bot açılınca (osu! bağlantısı ilk hazır olduğunda) bir kez: önceki çalışmadan açık kalmış
     * olabilecek son lobiler kapatılır. Zaten kapanmış lobide komut etkisizdir.
     */
    closeLeftovers() {
      const since = new Date(Date.now() - LEFTOVER_WINDOW_MS).toISOString();
      for (const lobbyId of repos.rankedMatches.recentLobbyIds(since, LEFTOVER_LIMIT)) {
        if (!byLobbyId.has(lobbyId)) transport.closeLobby(`#mp_${lobbyId}`, { stale: true });
      }
    },

    /**
     * Kapanış: açık lobiler kapatılır, zamanlayıcılar durur.
     * @returns {number} Kapatma komutu gönderilen lobi sayısı
     */
    stop() {
      let closed = 0;
      for (const lobby of active.values()) {
        if (lobby.channel) {
          transport.closeLobby(lobby.channel);
          closed += 1;
        }
        clearTimeout(lobby.timer);
        clearTimeout(lobby.leaveTimer);
      }
      active.clear();
      byLobbyId.clear();
      waiting.length = 0;
      return closed;
    },
  };
}

/** @typedef {ReturnType<typeof createLobbyManager>} LobbyManager */
