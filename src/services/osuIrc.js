/**
 * osu! IRC (Bancho) istemcisi — Faz 8. Yeni paket yok: Node'un yerleşik `node:net` modülü.
 *
 * - Giriş: `PASS` / `NICK` / `USER`; `001` gelince hazır. `464` (şifre yanlış) gelince yeniden
 *   bağlanmayı bırakır ve `authFailed` yayar (yanlış şifreyle sunucuyu yormamak için).
 * - `PING` → `PONG` hemen (hız sınırına takılmaz). 3 dk hiç veri gelmezse bağlantı koptu sayılır.
 * - Kopunca artan beklemeyle (1 sn, 2 sn, 4 sn … en fazla 60 sn) yeniden bağlanır; katılınan
 *   kanallara (`#mp_…`) yeniden girer.
 * - Mesajlar gönderim kuyruğundan **hız sınırıyla** gider (varsayılan 5 sn'de en fazla 4).
 * - Güvenlik: şifre hiçbir günlüğe, olaya veya hata mesajına yazılmaz; giden metinlerden `\r`,
 *   `\n` ve `\0` ayıklanır (oyuncu adı/metni ile IRC komutu enjekte edilemez); hedef doğrulanır.
 *
 * Olaylar (`on(ad, fn)`):
 *   ready · disconnected {reason} · authFailed · message {from, target, text} · join {nick, channel}
 *   · part {nick, channel}
 */
import { EventEmitter } from 'node:events';
import net from 'node:net';
import { logger as defaultLogger } from '../lib/logger.js';

export const IRC_HOST = 'irc.ppy.sh';
export const IRC_PORT = 6667;
export const RECONNECT_BASE_MS = 1_000;
export const RECONNECT_MAX_MS = 60_000;
/** Bu süre boyunca sunucudan hiç veri gelmezse bağlantı ölü sayılır (Bancho düzenli PING atar). */
export const IDLE_TIMEOUT_MS = 3 * 60_000;
/** Varsayılan hız sınırı: `windowMs` içinde en fazla `limit` mesaj. */
export const DEFAULT_RATE_LIMIT = Object.freeze({ limit: 4, windowMs: 5_000 });
/** Kuyrukta bekleyebilecek en fazla mesaj (bağlantı uzun süre yoksa bellek büyümesin). */
export const MAX_QUEUE = 200;
/** Bir PRIVMSG metninin en fazla uzunluğu (IRC satırı 512 bayt). */
export const MAX_TEXT_LENGTH = 400;

/** Kanal veya kullanıcı adı (IRC biçiminde, boşluk yerine `_`). */
const TARGET_PATTERN = /^#?[A-Za-z0-9_\-[\]]{1,50}$/;

/**
 * osu! kullanıcı adını IRC takma adına çevirir (boşluk → `_`).
 * @param {string} name
 */
export const ircNick = (name) => name.trim().replace(/ /g, '_');

/**
 * Metinden satır sonu ve NUL karakterlerini ayıklar, uzunluğu sınırlar (komut enjeksiyonu yok).
 * @param {string} text
 */
export function sanitizeText(text) {
  return String(text)
    .replace(/[\r\n\0]+/g, ' ')
    .slice(0, MAX_TEXT_LENGTH);
}

/**
 * Tek bir IRC satırını çözer (saf).
 * `:nick!user@host PRIVMSG #mp_1 :merhaba` → { nick: 'nick', command: 'PRIVMSG', params: ['#mp_1', 'merhaba'] }
 * @param {string} line
 * @returns {{ prefix: string | null, nick: string | null, command: string, params: string[] } | null}
 */
export function parseIrcLine(line) {
  let rest = line.replace(/\r$/, '');
  if (rest.length === 0) return null;
  let prefix = null;
  if (rest.startsWith(':')) {
    const space = rest.indexOf(' ');
    if (space === -1) return null;
    prefix = rest.slice(1, space);
    rest = rest.slice(space + 1).trimStart();
  }
  const trailingAt = rest.indexOf(' :');
  let trailing = null;
  if (rest.startsWith(':')) {
    trailing = rest.slice(1);
    rest = '';
  } else if (trailingAt !== -1) {
    trailing = rest.slice(trailingAt + 2);
    rest = rest.slice(0, trailingAt);
  }
  const parts = rest.split(' ').filter(Boolean);
  const command = parts.shift();
  if (!command) return null;
  if (trailing !== null) parts.push(trailing);
  const nick = prefix ? prefix.split('!')[0] : null;
  return { prefix, nick, command: command.toUpperCase(), params: parts };
}

/**
 * @param {object} options
 * @param {string} options.username Bot osu! hesabının adı
 * @param {string} options.password osu! IRC şifresi (yalnızca ortam değişkeninden)
 * @param {(host: string, port: number) => import('node:net').Socket} [options.connect] Testte sahte soket
 * @param {{ limit: number, windowMs: number }} [options.rateLimit]
 * @param {() => number} [options.now]
 * @param {import('pino').Logger} [options.logger]
 */
export function createOsuIrc({
  username,
  password,
  connect = (host, port) => net.createConnection({ host, port }),
  rateLimit = DEFAULT_RATE_LIMIT,
  now = Date.now,
  logger = defaultLogger,
}) {
  if (!username || !password) throw new Error('osu! IRC için kullanıcı adı ve şifre gerekli.');
  const nick = ircNick(username);
  const events = new EventEmitter();

  /** @type {import('node:net').Socket | null} */
  let socket = null;
  let ready = false;
  let stopped = true;
  let authFailed = false;
  let attempt = 0;
  let buffer = '';
  /** @type {string[]} Gönderilmeyi bekleyen satırlar */
  const queue = [];
  /** Son pencere içindeki gönderim zamanları (ms) */
  let sentAt = [];
  /** Yeniden bağlanınca tekrar girilecek kanallar */
  const channels = new Set();
  let reconnectTimer = null;
  let flushTimer = null;
  let idleTimer = null;

  /** Dinleyicideki bir hata bağlantıyı (ve botu) düşürmesin, yeniden bağlanmayı engellemesin. */
  function emit(name, payload) {
    for (const listener of events.listeners(name)) {
      try {
        listener(payload);
      } catch (error) {
        logger.error({ err: error, event: name }, 'osu! IRC olayı işlenemedi');
      }
    }
  }

  /** Kuyruğu atlayarak doğrudan yazar (giriş, PONG). */
  function writeRaw(line) {
    socket?.write(`${line}\r\n`);
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      logger.warn('osu! IRC: sunucudan uzun süre veri gelmedi, yeniden bağlanılıyor');
      socket?.destroy();
    }, IDLE_TIMEOUT_MS);
    idleTimer.unref?.();
  }

  /** Hız sınırına uyarak kuyruktaki satırları gönderir. */
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = null;
    while (ready && queue.length > 0) {
      const at = now();
      sentAt = sentAt.filter((t) => at - t < rateLimit.windowMs);
      if (sentAt.length >= rateLimit.limit) {
        const wait = rateLimit.windowMs - (at - sentAt[0]);
        flushTimer = setTimeout(flush, Math.max(1, wait));
        flushTimer.unref?.();
        return;
      }
      sentAt.push(at);
      writeRaw(queue.shift());
    }
  }

  /** @param {string} line */
  function enqueue(line) {
    if (queue.length >= MAX_QUEUE) {
      logger.warn({ queued: queue.length }, 'osu! IRC gönderim kuyruğu dolu, mesaj atıldı');
      return false;
    }
    queue.push(line);
    flush();
    return true;
  }

  /** @param {string} line */
  function handleLine(line) {
    const msg = parseIrcLine(line);
    if (!msg) return;
    switch (msg.command) {
      case 'PING':
        writeRaw(`PONG :${sanitizeText(msg.params[0] ?? '')}`);
        return;
      case '001':
        ready = true;
        attempt = 0;
        logger.info({ nick }, 'osu! IRC bağlantısı hazır');
        for (const channel of channels) queue.unshift(`JOIN ${channel}`);
        emit('ready');
        flush();
        return;
      case '464':
        authFailed = true;
        logger.error(
          'osu! IRC girişi reddedildi: OSU_IRC_USERNAME / OSU_IRC_PASSWORD yanlış. Lobi kapalı; /eslestir maç kurmaz.',
        );
        emit('authFailed');
        socket?.destroy();
        return;
      case 'PRIVMSG': {
        const [target, text = ''] = msg.params;
        if (msg.nick && target) emit('message', { from: msg.nick, target, text });
        return;
      }
      case 'JOIN': {
        const channel = msg.params[0];
        if (msg.nick && channel) emit('join', { nick: msg.nick, channel });
        return;
      }
      case 'PART': {
        const channel = msg.params[0];
        if (msg.nick && channel) emit('part', { nick: msg.nick, channel });
        return;
      }
      default:
    }
  }

  function scheduleReconnect() {
    if (stopped || authFailed || reconnectTimer) return;
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** attempt);
    attempt += 1;
    logger.info({ delayMs: delay, attempt }, 'osu! IRC yeniden bağlanacak');
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      open();
    }, delay);
    reconnectTimer.unref?.();
  }

  function open() {
    if (stopped) return;
    buffer = '';
    ready = false;
    const current = connect(IRC_HOST, IRC_PORT);
    socket = current;
    current.setEncoding?.('utf8');
    current.on('connect', () => {
      // Şifre yalnızca bu satırda sokete gider; hiçbir yere yazılmaz.
      writeRaw(`PASS ${password}`);
      writeRaw(`NICK ${nick}`);
      writeRaw(`USER ${nick} 0 * :${nick}`);
      resetIdle();
    });
    current.on('data', (chunk) => {
      resetIdle();
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      if (buffer.length > 8192) buffer = ''; // bozuk akış: belleği koru
      for (const line of lines) handleLine(line);
    });
    current.on('error', (error) => {
      logger.warn({ code: error?.code }, 'osu! IRC bağlantı hatası');
    });
    current.on('close', () => {
      if (socket !== current) return;
      const wasReady = ready;
      ready = false;
      socket = null;
      clearTimeout(idleTimer);
      clearTimeout(flushTimer);
      flushTimer = null;
      emit('disconnected', { reason: authFailed ? 'auth' : 'closed', wasReady });
      scheduleReconnect();
    });
  }

  return {
    /** @type {EventEmitter['on']} */
    on: (name, fn) => events.on(name, fn),
    /** @type {EventEmitter['off']} */
    off: (name, fn) => events.off(name, fn),

    /** Giriş yapılmış ve mesaj gönderilebilir mi? */
    get connected() {
      return ready;
    },
    /** Şifre reddedildi mi (yeniden bağlanılmaz)? */
    get authFailed() {
      return authFailed;
    },
    /** Botun IRC takma adı. */
    nick,

    /** Bağlanır (bir kez çağrılır; kopunca kendisi yeniden bağlanır). */
    start() {
      if (!stopped) return;
      stopped = false;
      open();
    },

    /** Bağlantıyı kapatır, yeniden bağlanmayı durdurur. */
    stop() {
      stopped = true;
      clearTimeout(reconnectTimer);
      clearTimeout(flushTimer);
      clearTimeout(idleTimer);
      reconnectTimer = flushTimer = null;
      if (socket) {
        writeRaw('QUIT :Lumia kapanıyor');
        socket.destroy();
      }
      socket = null;
      ready = false;
    },

    /**
     * Kanala veya kişiye mesaj (hız sınırlı kuyruk).
     * @param {string} target `#mp_123` veya `BanchoBot`
     * @param {string} text
     * @returns {boolean} false: hedef geçersiz veya kuyruk dolu
     */
    say(target, text) {
      const to = ircNick(String(target));
      if (!TARGET_PATTERN.test(to)) return false;
      return enqueue(`PRIVMSG ${to} :${sanitizeText(text)}`);
    },

    /** @param {string} channel `#mp_123` */
    join(channel) {
      if (!TARGET_PATTERN.test(channel) || !channel.startsWith('#')) return false;
      channels.add(channel);
      return enqueue(`JOIN ${channel}`);
    },

    /** @param {string} channel */
    part(channel) {
      if (!channels.delete(channel)) return false;
      return enqueue(`PART ${channel}`);
    },
  };
}

/** @typedef {ReturnType<typeof createOsuIrc>} OsuIrc */
