/**
 * `LobbyTransport` — lobi yöneticisinin osu!'yla konuştuğu arayüz (Faz 8). Gerçek uygulama
 * `osuIrc` + `banchoParser` kullanır; testlerde aynı arayüzü sağlayan sahte lobi verilir.
 *
 * @typedef {object} LobbyTransport
 * @property {() => boolean} isAvailable osu! bağlantısı hazır mı
 * @property {(title: string) => Promise<{ lobbyId: number, channel: string }>} createLobby
 *   `!mp make <ad>`; BanchoBot'un "Created the tournament match" yanıtıyla çözülür
 * @property {(channel: string, text: string) => void} say
 * @property {(channel: string) => void} closeLobby `!mp close` ve kanaldan çıkış
 * @property {(handler: (lobbyId: number, event: import('./lobbyMachine.js').LobbyEvent) => void) => void} onLobbyEvent
 * @property {(handler: () => void) => void} onDisconnect Bağlantı koptu (veya şifre reddedildi)
 */
import { BANCHO_BOT, lobbyIdOf, parseBanchoMessage, sameUser } from './banchoParser.js';

/** BanchoBot `!mp make` yanıtını bu kadar bekler. */
export const CREATE_TIMEOUT_MS = 15_000;

export class LobbyCreateError extends Error {
  /** @param {'baglanti_yok' | 'sinir' | 'zaman_asimi'} reason */
  constructor(reason) {
    super(`osu! lobisi açılamadı: ${reason}`);
    this.name = 'LobbyCreateError';
    this.reason = reason;
  }
}

/**
 * @param {object} deps
 * @param {import('./osuIrc.js').OsuIrc} deps.irc
 * @param {number} [deps.createTimeoutMs]
 * @returns {LobbyTransport}
 */
export function createBanchoTransport({ irc, createTimeoutMs = CREATE_TIMEOUT_MS }) {
  /** @type {{ title: string, resolve: Function, reject: Function, timer: any }[]} */
  const pending = [];
  /** @type {((lobbyId: number, event: any) => void)[]} */
  const lobbyHandlers = [];
  /** @type {(() => void)[]} */
  const disconnectHandlers = [];

  function settle(entry) {
    clearTimeout(entry.timer);
    pending.splice(pending.indexOf(entry), 1);
  }

  irc.on('message', ({ from, target, text }) => {
    if (sameUser(from, irc.nick)) return; // kendi mesajımız
    const lobbyId = lobbyIdOf(target);
    if (lobbyId === null) {
      // Özel mesaj: yalnızca BanchoBot'un `!mp make` yanıtları.
      if (!sameUser(from, BANCHO_BOT)) return;
      const event = parseBanchoMessage(text);
      if (event?.type === 'created') {
        // Ad birebir eşleşmeli; Bancho adı değiştirdiyse ve tek istek bekliyorsa o kabul edilir.
        const entry =
          pending.find((p) => p.title === event.title) ??
          (pending.length === 1 ? pending[0] : null);
        if (!entry) return;
        settle(entry);
        const channel = `#mp_${event.lobbyId}`;
        irc.join(channel); // yeniden bağlanınca tekrar girilsin diye kaydedilir
        entry.resolve({ lobbyId: event.lobbyId, channel });
      } else if (event?.type === 'createLimit' && pending.length > 0) {
        const entry = pending[0];
        settle(entry);
        entry.reject(new LobbyCreateError('sinir'));
      }
      return;
    }
    /** @type {import('./lobbyMachine.js').LobbyEvent | null} */
    let event;
    if (sameUser(from, BANCHO_BOT)) {
      const parsed = parseBanchoMessage(text);
      event = parsed && { type: 'bancho', event: parsed };
    } else {
      event = { type: 'chat', from, text };
    }
    if (event) for (const handler of lobbyHandlers) handler(lobbyId, event);
  });

  const disconnected = () => {
    for (const entry of [...pending]) {
      settle(entry);
      entry.reject(new LobbyCreateError('baglanti_yok'));
    }
    for (const handler of disconnectHandlers) handler();
  };
  irc.on('disconnected', disconnected);

  return {
    isAvailable: () => irc.connected,

    createLobby(title) {
      if (!irc.connected) return Promise.reject(new LobbyCreateError('baglanti_yok'));
      return new Promise((resolve, reject) => {
        const entry = { title, resolve, reject, timer: null };
        entry.timer = setTimeout(() => {
          settle(entry);
          reject(new LobbyCreateError('zaman_asimi'));
        }, createTimeoutMs);
        entry.timer.unref?.();
        pending.push(entry);
        irc.say(BANCHO_BOT, `!mp make ${title}`);
      });
    },

    say(channel, text) {
      irc.say(channel, text);
    },

    closeLobby(channel) {
      irc.say(channel, '!mp close');
      irc.part(channel);
    },

    onLobbyEvent(handler) {
      lobbyHandlers.push(handler);
    },

    onDisconnect(handler) {
      disconnectHandlers.push(handler);
    },
  };
}
