/**
 * BanchoBot mesajlarını olaylara çevirir (saf, Faz 8). Yalnızca **BanchoBot'tan** gelen metin
 * buraya verilir; oyuncuların yazdıkları (oylama numarası, ban/pick) lobi durum makinesinde ayrıca
 * ele alınır. Örnek mesajlar gerçek osu! multiplayer lobilerinden alınmıştır (testlere bak).
 *
 * Adlar BanchoBot metninde **boşluklu** gelir (`Cool Player`), IRC takma adında ise boşluk `_`
 * olur (`Cool_Player`); karşılaştırma için `sameUser` kullanılır.
 */

/** Bancho'nun sistem hesabı. */
export const BANCHO_BOT = 'BanchoBot';

/**
 * @typedef {{ type: 'created', lobbyId: number, title: string }
 *   | { type: 'createLimit' }
 *   | { type: 'joined', name: string, slot: number, team: 'red' | 'blue' | null }
 *   | { type: 'moved', name: string, slot: number }
 *   | { type: 'teamChanged', name: string, team: 'red' | 'blue' }
 *   | { type: 'left', name: string }
 *   | { type: 'hostChanged', name: string }
 *   | { type: 'allReady' }
 *   | { type: 'matchStarted' }
 *   | { type: 'matchFinished' }
 *   | { type: 'aborted' }
 *   | { type: 'playerFinished', name: string, score: number, passed: boolean }
 *   | { type: 'roll', name: string, value: number }
 *   | { type: 'beatmapChanged', beatmapId: number, title: string }
 *   | { type: 'invited', name: string }
 *   | { type: 'userNotFound' }
 *   | { type: 'closed' }} BanchoEvent
 */

/** Sırayla denenen kalıplar: [düzenli ifade, eşleşmeden olay üreten fonksiyon]. */
const PATTERNS = /** @type {const} */ ([
  [
    /^Created the tournament match https:\/\/osu\.ppy\.sh\/mp\/(\d+) (.+)$/,
    (m) => ({ type: 'created', lobbyId: Number(m[1]), title: m[2] }),
  ],
  [/^You cannot create any more tournament matches\b/, () => ({ type: 'createLimit' })],
  [
    /^(.+) joined in slot (\d+)(?: for team (red|blue))?\.$/,
    (m) => ({ type: 'joined', name: m[1], slot: Number(m[2]), team: m[3] ?? null }),
  ],
  [/^(.+) moved to slot (\d+)$/, (m) => ({ type: 'moved', name: m[1], slot: Number(m[2]) })],
  [
    /^(.+) changed to (Red|Blue)$/,
    (m) => ({ type: 'teamChanged', name: m[1], team: m[2].toLowerCase() }),
  ],
  [/^(.+) left the game\.$/, (m) => ({ type: 'left', name: m[1] })],
  [/^(.+) became the host\.$/, (m) => ({ type: 'hostChanged', name: m[1] })],
  [/^All players are ready$/, () => ({ type: 'allReady' })],
  [/^The match has started!$/, () => ({ type: 'matchStarted' })],
  [/^The match has finished!$/, () => ({ type: 'matchFinished' })],
  [/^Aborted the match$/, () => ({ type: 'aborted' })],
  [
    /^(.+) finished playing \(Score: (\d+), (PASSED|FAILED)\)\.$/,
    (m) => ({ type: 'playerFinished', name: m[1], score: Number(m[2]), passed: m[3] === 'PASSED' }),
  ],
  [/^(.+) rolls (\d+) point\(s\)$/, (m) => ({ type: 'roll', name: m[1], value: Number(m[2]) })],
  [
    /^Beatmap changed to: (.+) \(https:\/\/osu\.ppy\.sh\/b\/(\d+)\)$/,
    (m) => ({ type: 'beatmapChanged', beatmapId: Number(m[2]), title: m[1] }),
  ],
  [
    /^Changed beatmap to https:\/\/osu\.ppy\.sh\/b\/(\d+) (.+)$/,
    (m) => ({ type: 'beatmapChanged', beatmapId: Number(m[1]), title: m[2] }),
  ],
  [/^Invited (.+) to the room$/, (m) => ({ type: 'invited', name: m[1] })],
  [/^User not found$/, () => ({ type: 'userNotFound' })],
  [/^Closed the match$/, () => ({ type: 'closed' })],
]);

/**
 * BanchoBot metnini olaya çevirir; tanınmayan metin (ör. `!mp settings` çıktısı) için null.
 * @param {string} text
 * @returns {BanchoEvent | null}
 */
export function parseBanchoMessage(text) {
  if (typeof text !== 'string') return null;
  const clean = text.trim();
  for (const [pattern, build] of PATTERNS) {
    const match = pattern.exec(clean);
    if (match) return /** @type {BanchoEvent} */ (build(match));
  }
  return null;
}

/**
 * Ad karşılaştırma anahtarı: küçük harf, boşluk → `_` (BanchoBot metni ile IRC takma adı aynı olur).
 * @param {string} name
 */
export const userKey = (name) => String(name).trim().toLowerCase().replace(/ /g, '_');

/**
 * İki ad aynı osu! kullanıcısı mı? (`Cool Player` = `cool_player`)
 * @param {string} a
 * @param {string} b
 */
export const sameUser = (a, b) => userKey(a) === userKey(b);

/**
 * `#mp_123` → 123; başka kanal için null.
 * @param {string} channel
 * @returns {number | null}
 */
export function lobbyIdOf(channel) {
  const match = /^#mp_(\d{1,12})$/.exec(channel ?? '');
  return match ? Number(match[1]) : null;
}
