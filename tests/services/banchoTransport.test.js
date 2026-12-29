import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSE_ATTEMPTS,
  CLOSE_RETRY_MS,
  LobbyCreateError,
  createBanchoTransport,
} from '../../src/services/banchoTransport.js';

let irc, transport, events;
beforeEach(() => {
  vi.useFakeTimers();
  const emitter = new EventEmitter();
  irc = {
    nick: 'Lumia_Bot',
    connected: true,
    on: (n, f) => emitter.on(n, f),
    emit: (n, v) => emitter.emit(n, v),
    say: vi.fn(),
    join: vi.fn(),
    part: vi.fn(),
  };
  transport = createBanchoTransport({ irc, createTimeoutMs: 1000 });
  events = [];
  transport.onLobbyEvent((lobbyId, event) => events.push([lobbyId, event]));
});
afterEach(() => vi.useRealTimers());

const pm = (text, from = 'BanchoBot') => irc.emit('message', { from, target: 'Lumia_Bot', text });

describe('createBanchoTransport', () => {
  it('createLobby: !mp make gönderir, BanchoBot yanıtıyla lobi ID ve kanal döner', async () => {
    const promise = transport.createLobby('Lumia #12: a vs b');
    expect(irc.say).toHaveBeenCalledWith('BanchoBot', '!mp make Lumia #12: a vs b');
    pm('Created the tournament match https://osu.ppy.sh/mp/777 Lumia #12: a vs b');
    await expect(promise).resolves.toEqual({ lobbyId: 777, channel: '#mp_777' });
    expect(irc.join).toHaveBeenCalledWith('#mp_777');
  });

  it('eşzamanlı istekler adla eşleşir; başkasının "Created" mesajı sayılmaz', async () => {
    const a = transport.createLobby('Lumia #1: a vs b');
    const b = transport.createLobby('Lumia #2: c vs d');
    pm('Created the tournament match https://osu.ppy.sh/mp/9 Lumia #9: x vs y', 'Sahtekar');
    pm('Created the tournament match https://osu.ppy.sh/mp/2 Lumia #2: c vs d');
    pm('Created the tournament match https://osu.ppy.sh/mp/1 Lumia #1: a vs b');
    await expect(b).resolves.toMatchObject({ lobbyId: 2 });
    await expect(a).resolves.toMatchObject({ lobbyId: 1 });
  });

  it('lobi sınırı, zaman aşımı ve bağlantı yokluğu LobbyCreateError', async () => {
    const limited = transport.createLobby('Lumia #1: a vs b');
    pm(
      'You cannot create any more tournament matches. Please close any previous tournament matches you have open.',
    );
    await expect(limited).rejects.toMatchObject({ reason: 'sinir' });

    const slow = transport.createLobby('Lumia #2: a vs b');
    vi.advanceTimersByTime(1000);
    await expect(slow).rejects.toMatchObject({ reason: 'zaman_asimi' });

    const dropped = transport.createLobby('Lumia #3: a vs b');
    irc.emit('disconnected', {});
    await expect(dropped).rejects.toBeInstanceOf(LobbyCreateError);

    irc.connected = false;
    await expect(transport.createLobby('x')).rejects.toMatchObject({ reason: 'baglanti_yok' });
  });

  it('#mp_ kanalı: BanchoBot → bancho olayı, oyuncu → chat; kendi mesajımız yok sayılır', () => {
    irc.emit('message', { from: 'BanchoBot', target: '#mp_5', text: 'oyuncu1 rolls 42 point(s)' });
    irc.emit('message', { from: 'oyuncu1', target: '#mp_5', text: '2' });
    irc.emit('message', { from: 'Lumia_Bot', target: '#mp_5', text: '!mp close' });
    irc.emit('message', { from: 'BanchoBot', target: '#mp_5', text: 'Room name: x' });
    irc.emit('message', { from: 'oyuncu1', target: '#osu', text: 'selam' });
    expect(events).toEqual([
      [5, { type: 'bancho', event: { type: 'roll', name: 'oyuncu1', value: 42 } }],
      [5, { type: 'chat', from: 'oyuncu1', text: '2' }],
    ]);
  });

  const closes = () => irc.say.mock.calls.filter(([, text]) => text === '!mp close').length;

  it('closeLobby: kanaldan ancak BanchoBot kapanışı onaylayınca çıkılır', () => {
    transport.closeLobby('#mp_5');
    transport.closeLobby('#mp_5'); // ikinci istek yeniden göndermez
    expect(irc.say.mock.calls).toEqual([['#mp_5', '!mp close']]);
    expect(irc.part).not.toHaveBeenCalled();
    irc.emit('message', { from: 'oyuncu1', target: '#mp_5', text: 'Closed the match' });
    expect(irc.part).not.toHaveBeenCalled(); // oyuncunun yazdığı onay sayılmaz
    irc.emit('message', { from: 'BanchoBot', target: '#mp_5', text: 'Closed the match' });
    expect(irc.part).toHaveBeenCalledWith('#mp_5');
    vi.advanceTimersByTime(CLOSE_RETRY_MS * 5);
    expect(closes()).toBe(1);
  });

  it('closeLobby: onay gelmezse 3 kez dener, sonra bırakır; bağlantı yokken hak harcanmaz', () => {
    irc.connected = false;
    transport.closeLobby('#mp_5');
    vi.advanceTimersByTime(CLOSE_RETRY_MS * 4);
    expect(closes()).toBe(0);
    irc.connected = true;
    vi.advanceTimersByTime(CLOSE_RETRY_MS * 10);
    expect(closes()).toBe(CLOSE_ATTEMPTS);
    expect(irc.part).toHaveBeenCalledTimes(1);
  });

  it('closeLobby (stale): eski lobinin kanalına yeniden girer ve bir kez dener', () => {
    transport.closeLobby('#mp_5', { stale: true });
    expect(irc.join).toHaveBeenCalledWith('#mp_5');
    vi.advanceTimersByTime(CLOSE_RETRY_MS * 5);
    expect(closes()).toBe(1);
    expect(irc.part).toHaveBeenCalledWith('#mp_5');
  });

  it('bağlantı kopunca dinleyici çağrılır', () => {
    const onDisconnect = vi.fn();
    transport.onDisconnect(onDisconnect);
    irc.emit('disconnected', {});
    expect(onDisconnect).toHaveBeenCalledOnce();
  });
});
