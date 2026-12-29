import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IDLE_TIMEOUT_MS,
  RECONNECT_BASE_MS,
  RECONNECT_MAX_MS,
  createOsuIrc,
  ircNick,
  parseIrcLine,
  sanitizeText,
} from '../../src/services/osuIrc.js';
import { fakeConnector } from '../helpers/fakeSocket.js';

const PASSWORD = 'sahte-irc-sifresi-9f8e7d';

let net, logger, irc;
const logged = () =>
  JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls, logger.error.mock.calls]);

beforeEach(() => {
  vi.useFakeTimers();
  net = fakeConnector();
  logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  irc = createOsuIrc({
    username: 'Lumia Bot',
    password: PASSWORD,
    connect: net.connect,
    rateLimit: { limit: 2, windowMs: 1000 },
    logger,
  });
});
afterEach(() => {
  irc.stop();
  vi.useRealTimers();
});

/** Bağlanıp giriş yapar. */
function login() {
  irc.start();
  net.last.open();
  net.last.serverSends(':cho.ppy.sh 001 Lumia_Bot :Welcome to the osu!Bancho.');
  return net.last;
}

describe('parseIrcLine', () => {
  it('önek, komut, parametre ve son parametreyi ayırır', () => {
    expect(
      parseIrcLine(':BanchoBot!cho@ppy.sh PRIVMSG #mp_123 :oyuncu1 joined in slot 1.'),
    ).toEqual({
      prefix: 'BanchoBot!cho@ppy.sh',
      nick: 'BanchoBot',
      command: 'PRIVMSG',
      params: ['#mp_123', 'oyuncu1 joined in slot 1.'],
    });
    expect(parseIrcLine('PING :cho.ppy.sh')).toMatchObject({
      command: 'PING',
      params: ['cho.ppy.sh'],
    });
    expect(parseIrcLine(':cho.ppy.sh 464 Lumia :Bad authentication token.')).toMatchObject({
      command: '464',
    });
    expect(parseIrcLine('')).toBeNull();
    expect(parseIrcLine(':yalnizonek')).toBeNull();
  });

  it('ircNick boşlukları alt çizgiye çevirir; sanitizeText satır sonlarını ayıklar', () => {
    expect(ircNick('Lumia Bot')).toBe('Lumia_Bot');
    expect(sanitizeText('a\r\nQUIT :x\0b')).toBe('a QUIT :x b');
    expect(sanitizeText('x'.repeat(1000))).toHaveLength(400);
  });
});

describe('createOsuIrc — giriş', () => {
  it('irc.ppy.sh:6667, PASS/NICK/USER; 001 ile hazır', () => {
    const onReady = vi.fn();
    irc.on('ready', onReady);
    irc.start();
    const socket = net.last;
    expect([socket.host, socket.port]).toEqual(['irc.ppy.sh', 6667]);
    socket.open();
    expect(socket.written).toEqual([
      `PASS ${PASSWORD}`,
      'NICK Lumia_Bot',
      'USER Lumia_Bot 0 * :Lumia_Bot',
    ]);
    expect(irc.connected).toBe(false);
    socket.serverSends(':cho.ppy.sh 001 Lumia_Bot :Welcome');
    expect(irc.connected).toBe(true);
    expect(onReady).toHaveBeenCalledOnce();
  });

  it('şifre hiçbir günlüğe yazılmaz', async () => {
    login();
    net.last.drop();
    await vi.advanceTimersByTimeAsync(RECONNECT_BASE_MS);
    net.last.open();
    net.last.serverSends(':cho.ppy.sh 464 Lumia_Bot :Bad authentication token.');
    expect(logged()).not.toContain(PASSWORD);
  });

  it('464 (şifre yanlış): authFailed, yeniden bağlanmaz', async () => {
    const onAuth = vi.fn();
    irc.on('authFailed', onAuth);
    irc.start();
    net.last.open();
    net.last.serverSends(':cho.ppy.sh 464 Lumia_Bot :Bad authentication token.');
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_MS * 2);
    expect(onAuth).toHaveBeenCalledOnce();
    expect(irc.authFailed).toBe(true);
    expect(net.sockets).toHaveLength(1);
  });
});

describe('createOsuIrc — PING/PONG ve olaylar', () => {
  it('PING’e kuyruğu beklemeden PONG', () => {
    const socket = login();
    for (let i = 0; i < 5; i++) irc.say('#mp_1', `m${i}`); // hız sınırı dolar
    socket.serverSends('PING :cho.ppy.sh');
    expect(socket.written.at(-1)).toBe('PONG :cho.ppy.sh');
  });

  it('PRIVMSG / JOIN / PART olaya çevrilir; parçalı veri birleştirilir', () => {
    const socket = login();
    const messages = [];
    const joins = [];
    irc.on('message', (m) => messages.push(m));
    irc.on('join', (j) => joins.push(j));
    socket.emit('data', ':BanchoBot!cho@ppy.sh PRIVMSG Lumia_Bot :Created the tour');
    expect(messages).toEqual([]);
    socket.emit(
      'data',
      'nament match https://osu.ppy.sh/mp/42 Lumia #1\r\n:Lumia_Bot!cho@ppy.sh JOIN :#mp_42\r\n',
    );
    expect(messages).toEqual([
      {
        from: 'BanchoBot',
        target: 'Lumia_Bot',
        text: 'Created the tournament match https://osu.ppy.sh/mp/42 Lumia #1',
      },
    ]);
    expect(joins).toEqual([{ nick: 'Lumia_Bot', channel: '#mp_42' }]);
  });
});

describe('createOsuIrc — hız sınırı ve güvenlik', () => {
  it('pencerede en fazla `limit` mesaj; kalanlar süre dolunca sırayla', async () => {
    const socket = login();
    const before = socket.written.length;
    for (const text of ['1', '2', '3', '4', '5']) irc.say('BanchoBot', text);
    const sent = () => socket.written.slice(before);
    expect(sent()).toEqual(['PRIVMSG BanchoBot :1', 'PRIVMSG BanchoBot :2']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent()).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent().at(-1)).toBe('PRIVMSG BanchoBot :5');
  });

  it('bağlı değilken kuyruğa alır, giriş yapınca gönderir', () => {
    irc.start();
    irc.say('BanchoBot', '!mp make Lumia #1');
    net.last.open();
    expect(net.last.written).not.toContain('PRIVMSG BanchoBot :!mp make Lumia #1');
    net.last.serverSends(':cho.ppy.sh 001 Lumia_Bot :Welcome');
    expect(net.last.written).toContain('PRIVMSG BanchoBot :!mp make Lumia #1');
  });

  it('metinle IRC komutu enjekte edilemez; geçersiz hedef reddedilir', () => {
    const socket = login();
    irc.say('#mp_1', 'merhaba\r\nPRIVMSG BanchoBot :!mp close');
    expect(socket.written.at(-1)).toBe('PRIVMSG #mp_1 :merhaba PRIVMSG BanchoBot :!mp close');
    expect(irc.say('#mp_1 :x\r\nQUIT', 'a')).toBe(false);
    expect(irc.join('BanchoBot')).toBe(false);
  });
});

describe('createOsuIrc — yeniden bağlanma', () => {
  it('kopunca artan beklemeyle bağlanır (1, 2, 4 sn …), girişte sıfırlanır', async () => {
    const onDisconnected = vi.fn();
    irc.on('disconnected', onDisconnected);
    login();
    net.last.drop();
    expect(irc.connected).toBe(false);
    expect(onDisconnected).toHaveBeenCalledWith({ reason: 'closed', wasReady: true });

    await vi.advanceTimersByTimeAsync(RECONNECT_BASE_MS - 1);
    expect(net.sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(net.sockets).toHaveLength(2);
    net.last.drop(); // bağlanamadı
    await vi.advanceTimersByTimeAsync(2 * RECONNECT_BASE_MS);
    expect(net.sockets).toHaveLength(3);
    net.last.drop();
    await vi.advanceTimersByTimeAsync(4 * RECONNECT_BASE_MS);
    expect(net.sockets).toHaveLength(4);
    net.last.open();
    net.last.serverSends(':cho.ppy.sh 001 Lumia_Bot :Welcome');
    net.last.drop();
    await vi.advanceTimersByTimeAsync(RECONNECT_BASE_MS);
    expect(net.sockets).toHaveLength(5);
  });

  it('bekleme en fazla 60 sn', async () => {
    irc.start();
    for (let i = 0; i < 10; i++) {
      net.last.drop();
      await vi.advanceTimersByTimeAsync(RECONNECT_MAX_MS);
    }
    expect(net.sockets).toHaveLength(11);
  });

  it('yeniden bağlanınca katılınan kanallara tekrar girer', async () => {
    login();
    irc.join('#mp_42');
    net.last.drop();
    await vi.advanceTimersByTimeAsync(RECONNECT_BASE_MS);
    net.last.open();
    net.last.serverSends(':cho.ppy.sh 001 Lumia_Bot :Welcome');
    expect(net.last.written).toContain('JOIN #mp_42');
  });

  it('3 dk veri gelmezse bağlantıyı kapatıp yeniden bağlanır', async () => {
    login();
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS);
    expect(net.sockets[0].destroyed).toBe(true);
    await vi.advanceTimersByTimeAsync(RECONNECT_BASE_MS);
    expect(net.sockets).toHaveLength(2);
  });

  it('stop sonrası yeniden bağlanmaz', async () => {
    login();
    irc.stop();
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_MS);
    expect(net.sockets).toHaveLength(1);
    expect(net.sockets[0].written.at(-1)).toBe('QUIT :Lumia kapanıyor');
  });

  it('dinleyicideki hata günlüğe yazılır; sıradaki mesajlar ve yeniden bağlanma sürer', async () => {
    login();
    const seen = vi.fn();
    irc.on('message', () => {
      throw new Error('işleyici hatası');
    });
    irc.on('message', seen);
    irc.on('disconnected', () => {
      throw new Error('kopma işleyicisi hatası');
    });
    net.last.serverSends(':a!cho@ppy.sh PRIVMSG #mp_1 :bir', ':a!cho@ppy.sh PRIVMSG #mp_1 :iki');
    expect(seen).toHaveBeenCalledTimes(2);
    net.last.drop();
    await vi.advanceTimersByTimeAsync(RECONNECT_BASE_MS);
    expect(net.sockets).toHaveLength(2);
    expect(logger.error).toHaveBeenCalledTimes(3);
  });
});
