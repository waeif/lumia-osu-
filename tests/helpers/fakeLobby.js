/**
 * Lobi yöneticisi testleri için sahte `LobbyTransport`: gerçek osu! gerekmez. Lobi açma
 * isteklerini kaydeder, testin "BanchoBot gibi" olay göndermesini sağlar.
 */
import { LobbyCreateError } from '../../src/services/banchoTransport.js';

export function createFakeTransport() {
  let available = true;
  let nextLobbyId = 1000;
  /** @type {{ title: string, resolve: Function, reject: Function }[]} */
  const creating = [];
  /** @type {{ channel: string, text: string }[]} */
  const said = [];
  const closed = [];
  let lobbyHandler = () => {};
  let disconnectHandler = () => {};
  return {
    said,
    closed,
    creating,
    /** @type {import('../../src/services/banchoTransport.js').LobbyTransport['isAvailable']} */
    isAvailable: () => available,
    createLobby(title) {
      if (!available) return Promise.reject(new LobbyCreateError('baglanti_yok'));
      return new Promise((resolve, reject) => creating.push({ title, resolve, reject }));
    },
    say: (channel, text) => said.push({ channel, text }),
    closeLobby: (channel) => closed.push(channel),
    onLobbyEvent: (handler) => {
      lobbyHandler = handler;
    },
    onDisconnect: (handler) => {
      disconnectHandler = handler;
    },

    // --- Test kontrolleri ---
    /** Bekleyen ilk lobi isteğini BanchoBot gibi onaylar. */
    async confirmCreate(index = 0) {
      const lobbyId = nextLobbyId++;
      const [entry] = creating.splice(index, 1);
      entry.resolve({ lobbyId, channel: `#mp_${lobbyId}` });
      await Promise.resolve();
      await Promise.resolve();
      return lobbyId;
    },
    async failCreate(index = 0) {
      const [entry] = creating.splice(index, 1);
      entry.reject(new LobbyCreateError('sinir'));
      await Promise.resolve();
      await Promise.resolve();
    },
    bancho: (lobbyId, event) => lobbyHandler(lobbyId, { type: 'bancho', event }),
    chat: (lobbyId, from, text) => lobbyHandler(lobbyId, { type: 'chat', from, text }),
    setAvailable(value) {
      available = value;
    },
    disconnect() {
      available = false;
      disconnectHandler();
    },
    /** Kanala yazılanlar (yalnızca metin). */
    textsOf: (channel) => said.filter((s) => s.channel === channel).map((s) => s.text),
  };
}
