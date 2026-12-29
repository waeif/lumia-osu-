/**
 * Baştan sona testler için sahte BanchoBot: botun sokete yazdığı IRC satırlarını okur ve gerçek
 * osu! sunucusunun verdiği metinlerle yanıtlar. Oyuncular da aynı soketten yazar/katılır.
 */
export const LOBBY_ID = 987654;
const CHANNEL = `#mp_${LOBBY_ID}`;

/** @param {import('./fakeSocket.js').FakeSocket} socket @param {string} botNick */
export function createFakeBancho(socket, botNick) {
  let read = 0;
  const bot = (target, text) =>
    socket.serverSends(`:BanchoBot!cho@ppy.sh PRIVMSG ${target} :${text}`);
  return {
    /** Botun lobiye yazdığı tüm metinler. */
    said: () =>
      socket.written
        .filter((l) => l.startsWith(`PRIVMSG ${CHANNEL} :`))
        .map((l) => l.slice(`PRIVMSG ${CHANNEL} :`.length)),

    /** Yazılmış ama yanıtlanmamış komutları yanıtlar. */
    respond() {
      while (read < socket.written.length) {
        const line = socket.written[read++];
        const make = /^PRIVMSG BanchoBot :!mp make (.+)$/.exec(line);
        if (make) {
          bot(botNick, `Created the tournament match https://osu.ppy.sh/mp/${LOBBY_ID} ${make[1]}`);
        } else if (line === `PRIVMSG ${CHANNEL} :!mp close`) {
          bot(CHANNEL, 'Closed the match');
        } else if (line.startsWith(`PRIVMSG ${CHANNEL} :!mp start`)) {
          bot(CHANNEL, 'The match has started!');
        }
      }
    },

    lobby: (text) => bot(CHANNEL, text),
    player: (nick, text) => socket.serverSends(`:${nick}!cho@ppy.sh PRIVMSG ${CHANNEL} :${text}`),
  };
}
