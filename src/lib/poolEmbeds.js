/**
 * Mappool embed'leri (Faz 8): ortak `createEmbed` ve palet. Map adları kullanıcı/osu! metnidir,
 * Markdown'dan arındırılır; bağlantılar osu! beatmap sayfasına gider.
 */
import { escapeMarkdown } from 'discord.js';
import { SLOT_GROUPS } from '../db/repositories/mapPoolRepository.js';
import { COLORS, EMOJI } from './constants.js';
import { createEmbed, truncate } from './embeds.js';
import { pageCount } from './rankedEmbeds.js';

/** Havuz kavramının emojisi (her yerde aynı). */
export const POOL_EMOJI = '🗂️';

/** Slot grubu başlıkları. */
const GROUP_LABELS = Object.freeze({
  NM: 'NM · NoMod',
  HD: 'HD · Hidden',
  HR: 'HR · HardRock',
  DT: 'DT · DoubleTime',
  FM: 'FM · FreeMod',
  TB: 'TB · Tiebreaker',
});

/**
 * Tek map satırı: "[NM1](bağlantı) Artist - Title [Diff] · ★5.37"
 * @param {import('../db/repositories/mapPoolRepository.js').PoolMap} map
 */
export function mapLine(map) {
  const name = truncate(`${map.artist} - ${map.title} [${map.version}]`, 70);
  return `[${map.slot}](https://osu.ppy.sh/b/${map.beatmapId}) ${escapeMarkdown(name)} · ★${map.stars.toFixed(2)}`;
}

/**
 * Slot dağılımı özeti: "NM 4 · HD 2 · HR 2 · DT 2 · FM 1 · TB 1"
 * @param {import('../db/repositories/mapPoolRepository.js').PoolMap[]} maps
 */
export function slotSummary(maps) {
  return SLOT_GROUPS.map((g) => [g, maps.filter((m) => m.slot.startsWith(g)).length])
    .filter(([, n]) => n > 0)
    .map(([g, n]) => `${g} ${n}`)
    .join(' · ');
}

/**
 * `/havuz goster` ve ekleme onayı: slot grupları ayrı alanlarda.
 * @param {import('../db/repositories/mapPoolRepository.js').MapPoolWithMaps} pool
 * @param {{ created?: boolean }} [options]
 */
export function poolEmbed(pool, { created = false } = {}) {
  const fields = SLOT_GROUPS.map((group) => ({
    group,
    maps: pool.maps.filter((m) => m.slot.startsWith(group)),
  }))
    .filter(({ maps }) => maps.length > 0)
    .map(({ group, maps }) => ({
      name: GROUP_LABELS[group],
      value: maps.map(mapLine).join('\n'),
    }));
  return createEmbed({
    color: created ? COLORS.success : COLORS.osu,
    title: `${created ? EMOJI.success : POOL_EMOJI} ${created ? 'Havuz eklendi' : 'Havuz'}: ${pool.name}`,
    description: [
      `${EMOJI.elo} ELO **${pool.elo}** · ${pool.maps.length} map (${slotSummary(pool.maps)})`,
      'Eşleşmede maç ELO’suna en yakın havuzlar oylamaya çıkar.',
    ].join('\n'),
    fields,
  });
}

/**
 * `/havuz liste` sayfası: kod bloğunda hizalı ad / ELO / map sayısı.
 * @param {import('../db/pagination.js').Page<import('../db/repositories/mapPoolRepository.js').MapPool>} page
 */
export function poolListEmbed(page) {
  const title = `${POOL_EMOJI} Havuzlar`;
  if (page.total === 0) {
    return createEmbed({
      color: COLORS.info,
      title,
      description:
        'Bu sunucuda henüz havuz yok. `/havuz ekle` ile ekle; havuz yoksa oyuncular mapleri lobide kendileri seçer.',
    });
  }
  const col = (text, width) => {
    const clean = String(text).replace(/`/g, "'");
    return clean.length > width ? `${clean.slice(0, width - 1)}…` : clean.padEnd(width);
  };
  const rows = page.items.map((p) => `${col(p.name, 24)} ${col(p.elo, 5)} ${p.mapCount}`);
  return createEmbed({
    color: COLORS.info,
    title,
    description: [
      '```',
      `${col('Ad', 24)} ${col('ELO', 5)} Map`,
      ...rows,
      '```',
      `Sayfa ${page.page} / ${pageCount(page)} · ${page.total} havuz · ayrıntı: \`/havuz goster\``,
    ].join('\n'),
  });
}
