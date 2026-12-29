/**
 * Ban/pick ve skor kuralları (Faz 9) — saf fonksiyonlar, lobi durum makinesi kullanır.
 *
 * - BO7: 4 map kazanan maçı alır; 3–3 olursa havuzda TB varsa TB oynanır.
 * - Her taraf 1 ban (önce roll'u kaybeden, sonra kazanan); ilk pick roll'u kazananda, sonra
 *   sırayla. Havuz küçükse (TB dışı 8 mapten az) ban atlanır; seçilecek map kalmazsa oynanmış
 *   mapler tekrar seçilebilir (banlılar hariç).
 * - Her mapte NoFail (FM/TB: Freemod); skor ScoreV2, 2v2'de takım toplamı.
 */
import { userKey } from './banchoParser.js';

export const WIN_SCORE = 4;
/** Ban için TB dışı en az map: 2 ban + en fazla 6 pick (TB ayrı). */
export const MIN_MAPS_FOR_BANS = 2 + 2 * (WIN_SCORE - 1);

/**
 * @typedef {{ slot: string, beatmapId: number, artist: string, title: string, version: string }} DraftMap
 */

/** `!mp mods` değeri. */
export function modsFor(slot) {
  const group = slot.slice(0, 2);
  if (group === 'FM' || slot === 'TB') return 'Freemod';
  return group === 'NM' ? 'NF' : `${group} NF`;
}

/** @param {DraftMap[]} maps */
const withoutTb = (maps) => maps.filter((m) => m.slot !== 'TB');

/** @param {DraftMap[]} maps */
export const bansEnabled = (maps) => withoutTb(maps).length >= MIN_MAPS_FOR_BANS;

/**
 * Banlanabilir mapler: TB ve banlılar hariç.
 * @param {DraftMap[]} maps
 * @param {string[]} banned
 */
export const banOptions = (maps, banned) => withoutTb(maps).filter((m) => !banned.includes(m.slot));

/**
 * Seçilebilir mapler: TB, banlı ve oynanmış hariç; hiç kalmadıysa oynanmışlar da seçilebilir.
 * @param {DraftMap[]} maps
 * @param {string[]} banned
 * @param {string[]} picked
 */
export function pickOptions(maps, banned, picked) {
  const open = banOptions(maps, banned);
  const fresh = open.filter((m) => !picked.includes(m.slot));
  return fresh.length > 0 ? fresh : open;
}

/**
 * Map kodu (`NM2`, `hd1`; büyük/küçük harf duyarsız): ban mı pick mi olduğunu aşama belirler.
 * Eski alışkanlıkla başına `ban`/`pick` yazılırsa `kind` dolar. Tanınmayan metin için null.
 * @param {string} text
 * @returns {{ kind: 'ban' | 'pick' | null, slot: string } | null}
 */
export function parseDraftCommand(text) {
  const match = /^(?:(ban|pick)\s+)?(nm[1-6]|hd[1-4]|hr[1-4]|dt[1-4]|fm[1-4]|tb)$/i.exec(
    String(text ?? '').trim(),
  );
  return match
    ? {
        kind: /** @type {'ban' | 'pick' | null} */ (match[1]?.toLowerCase() ?? null),
        slot: match[2].toUpperCase(),
      }
    : null;
}

/**
 * Mapin takım skorları: maçtaki oyuncuların BanchoBot'un bildirdiği skorlarının toplamı
 * (bitirmeyen 0). Lobideki başka birinin skoru sayılmaz.
 * @param {{ key: string, team: 1 | 2 }[]} players
 * @param {Record<string, number>} scores userKey → skor
 * @returns {{ 1: number, 2: number }}
 */
export function teamTotals(players, scores) {
  const totals = { 1: 0, 2: 0 };
  for (const p of players) totals[p.team] += scores[userKey(p.key)] ?? 0;
  return totals;
}

/** Skoru `812.345` biçiminde yazar. */
export const formatScore = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** `NM1 (Artist - Title [Version])`, lobi mesajı için kısaltılmış. */
export function mapLabel(map) {
  const text = `${map.slot} (${map.artist} - ${map.title} [${map.version}])`;
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

/** Seçenek listesi: `NM1, NM3, HD2 …` */
export const slotList = (maps) => maps.map((m) => m.slot).join(', ');

/** Seçenekler mod başına bir satır: `['NM1, NM3', 'HD2', …]` (lobide alt alta yazılır). */
export function slotLines(maps) {
  const groups = new Map();
  for (const map of maps) {
    const mod = map.slot.slice(0, 2);
    groups.set(mod, [...(groups.get(mod) ?? []), map]);
  }
  return [...groups.values()].map(slotList);
}
