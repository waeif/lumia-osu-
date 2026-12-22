/**
 * osu! IRC testleri için sahte TCP soketi: yazılan satırları toplar, sunucu satırı "gönderir".
 */
import { EventEmitter } from 'node:events';

export class FakeSocket extends EventEmitter {
  constructor() {
    super();
    /** @type {string[]} */
    this.written = [];
    this.destroyed = false;
  }

  setEncoding() {}

  /** @param {string} data */
  write(data) {
    this.written.push(...data.split('\r\n').filter(Boolean));
    return true;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    queueMicrotask(() => this.emit('close'));
  }

  /** Sunucudan satır(lar) gelir. */
  serverSends(...lines) {
    this.emit('data', lines.map((l) => `${l}\r\n`).join(''));
  }

  /** Soket bağlandı (net 'connect' olayı). */
  open() {
    this.emit('connect');
  }

  /** Bağlantı karşı taraftan koptu. */
  drop() {
    this.destroyed = true;
    this.emit('close');
  }
}

/**
 * Her bağlantıda yeni sahte soket üreten `connect` fonksiyonu.
 */
export function fakeConnector() {
  /** @type {FakeSocket[]} */
  const sockets = [];
  const connect = (host, port) => {
    const socket = new FakeSocket();
    socket.host = host;
    socket.port = port;
    sockets.push(socket);
    return socket;
  };
  return {
    connect,
    sockets,
    get last() {
      return sockets.at(-1);
    },
  };
}
