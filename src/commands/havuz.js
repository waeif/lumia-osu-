/**
 * /havuz — sunucunun mappool'ları (Faz 8). **Tüm alt komutlar yalnızca "Sunucuyu Yönet"**:
 * Discord'daki gizleme görünümdür, yetki her çağrıda ve her butonda `requireGuildAdmin` ile
 * sunucu tarafında yeniden kontrol edilir. Yanıtlar yalnızca kullanana görünür.
 *
 * - `ekle ad elo nm [hd] [hr] [dt] [fm] [tb]`: map ID'leri (veya osu! bağlantıları) osu! API'den
 *   tek istekte doğrulanır. Discord modalı en fazla 5 alan aldığı için slotlar komut seçeneğidir;
 *   böylece hata mesajı hangi seçeneğin yanlış olduğunu söyler.
 * - `liste [sayfa]`, `goster havuz` (otomatik tamamlama), `sil havuz` (🗑️ Sil / ↩️ Vazgeç, 5 dk).
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  escapeMarkdown,
} from 'discord.js';
import { CONFIRM_TIMEOUT_MS } from '../lib/constants.js';
import { errorEmbed, infoEmbed, successEmbed, warningEmbed } from '../lib/embeds.js';
import { pageButtons, parsePageId } from '../lib/pageButtons.js';
import { isGuildAdmin, requireGuildAdmin } from '../lib/permissions.js';
import { POOL_EMOJI, poolEmbed, poolListEmbed, slotSummary } from '../lib/poolEmbeds.js';
import { pageCount } from '../lib/rankedEmbeds.js';
import {
  POOL_ELO_MAX,
  POOL_ELO_MIN,
  POOL_NAME_MAX,
  SLOT_LIMITS,
} from '../services/mapPoolService.js';

const NO_MENTIONS = Object.freeze({ parse: [] });
const EPHEMERAL = MessageFlags.Ephemeral;

/** Slot seçeneği: boşlukla ayrılmış map ID'leri. */
const slotOption =
  (name, description, required = false) =>
  (option) =>
    option.setName(name).setDescription(description).setRequired(required).setMaxLength(400);

export const data = new SlashCommandBuilder()
  .setName('havuz')
  .setDescription('Mappool yönetimi (Sunucuyu Yönet izni gerekir)')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) =>
    sub
      .setName('ekle')
      .setDescription('Yeni havuz ekler; map ID’leri osu!’dan doğrulanır')
      .addStringOption((o) =>
        o
          .setName('ad')
          .setDescription('Havuzun adı, ör. Başlangıç 1000')
          .setRequired(true)
          .setMaxLength(POOL_NAME_MAX),
      )
      .addIntegerOption((o) =>
        o
          .setName('elo')
          .setDescription('Havuzun hitap ettiği ELO (maçlar en yakın havuzları oylar)')
          .setRequired(true)
          .setMinValue(POOL_ELO_MIN)
          .setMaxValue(POOL_ELO_MAX),
      )
      .addStringOption(
        slotOption(
          'nm',
          `NoMod map ID’leri (${SLOT_LIMITS.NM.min}–${SLOT_LIMITS.NM.max}), boşlukla: 129891 658127`,
          true,
        ),
      )
      .addStringOption(slotOption('hd', `Hidden map ID’leri (en fazla ${SLOT_LIMITS.HD.max})`))
      .addStringOption(slotOption('hr', `HardRock map ID’leri (en fazla ${SLOT_LIMITS.HR.max})`))
      .addStringOption(slotOption('dt', `DoubleTime map ID’leri (en fazla ${SLOT_LIMITS.DT.max})`))
      .addStringOption(slotOption('fm', `FreeMod map ID’leri (en fazla ${SLOT_LIMITS.FM.max})`))
      .addStringOption(slotOption('tb', 'Tiebreaker map ID’si (tek)')),
  )
  .addSubcommand((sub) =>
    sub
      .setName('liste')
      .setDescription('Sunucunun havuzlarını ELO sırasıyla listeler')
      .addIntegerOption((o) =>
        o.setName('sayfa').setDescription('Sayfa numarası (1’den başlar)').setMinValue(1),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('goster')
      .setDescription('Havuzun slotlarını, map adlarını ve yıldızlarını gösterir')
      .addStringOption((o) =>
        o
          .setName('havuz')
          .setDescription('Havuz (yazmaya başla, listeden seç)')
          .setRequired(true)
          .setAutocomplete(true)
          .setMaxLength(POOL_NAME_MAX),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('sil')
      .setDescription('Havuzu siler (onay ister)')
      .addStringOption((o) =>
        o
          .setName('havuz')
          .setDescription('Silinecek havuz (listeden seç)')
          .setRequired(true)
          .setAutocomplete(true)
          .setMaxLength(POOL_NAME_MAX),
      ),
  );

/** @param {number} page */
export const listPageId = (page) => `havuz:sayfa:liste-${page}`;

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  // Yetki: her çağrıda sunucu tarafında (Discord'daki gizleme yetki sayılmaz).
  requireGuildAdmin(interaction);
  switch (interaction.options.getSubcommand()) {
    case 'ekle':
      return add(interaction, ctx);
    case 'liste':
      return list(interaction, ctx, interaction.options.getInteger('sayfa') ?? 1, 'reply');
    case 'goster':
      return show(interaction, ctx);
    case 'sil':
      return askDelete(interaction, ctx);
    default:
  }
}

/**
 * osu! API çağrısı 1 sn'yi aşabilir: önce defer.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function add(interaction, ctx) {
  await interaction.deferReply({ flags: EPHEMERAL });
  const { options } = interaction;
  const pool = await ctx.pools.add({
    guildId: interaction.guildId,
    actorId: interaction.user.id,
    name: options.getString('ad', true),
    elo: options.getInteger('elo', true),
    form: Object.fromEntries(
      ['nm', 'hd', 'hr', 'dt', 'fm', 'tb'].map((k) => [k, options.getString(k)]),
    ),
  });
  await interaction.editReply({
    embeds: [poolEmbed(pool, { created: true })],
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction | import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {number} requested
 * @param {'reply' | 'update'} mode
 */
async function list(interaction, ctx, requested, mode) {
  let result = ctx.repos.mapPools.page(interaction.guildId, { page: requested });
  if (result.items.length === 0 && result.total > 0) {
    result = ctx.repos.mapPools.page(interaction.guildId, { page: pageCount(result) });
  }
  const payload = {
    embeds: [poolListEmbed(result)],
    components:
      pageCount(result) > 1 ? [pageButtons(listPageId, result.page, pageCount(result))] : [],
    allowedMentions: NO_MENTIONS,
  };
  if (mode === 'update') await interaction.update(payload);
  else await interaction.reply({ ...payload, flags: EPHEMERAL });
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function show(interaction, ctx) {
  const pool = ctx.pools.resolve(interaction.guildId, interaction.options.getString('havuz', true));
  await interaction.reply({
    embeds: [poolEmbed(pool)],
    flags: EPHEMERAL,
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * Onay butonunun kimliği: havuz + oluşturma zamanı (eski butonla başka bir havuz silinmesin).
 * @param {{ id: number, createdAt: string }} pool
 */
export const deleteKey = (pool) => `${pool.id}-${Date.parse(pool.createdAt).toString(36)}`;

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function askDelete(interaction, ctx) {
  const pool = ctx.pools.resolve(interaction.guildId, interaction.options.getString('havuz', true));
  const key = deleteKey(pool);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`havuz:sil-onayla:${key}`)
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🗑️')
      .setLabel('Sil'),
    new ButtonBuilder()
      .setCustomId(`havuz:sil-vazgec:${key}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('↩️')
      .setLabel('Vazgeç'),
  );
  await interaction.reply({
    embeds: [
      warningEmbed(
        `Havuz silinsin mi: ${pool.name}`,
        [
          `**${escapeMarkdown(pool.name)}** (ELO ${pool.elo}, ${slotSummary(pool.maps)}) silinecek.`,
          'Bu işlem geri alınamaz. Oynanmış maçların sonucu ve ELO’su değişmez; yalnızca havuz bağlantısı kalkar.',
          '',
          'Bu onay **5 dakika** geçerlidir.',
        ].join('\n'),
      ),
    ],
    components: [row],
    flags: EPHEMERAL,
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * Onay butonu ortak kontrolleri: yetki yeniden, süre, havuz hâlâ aynı mı.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {string | null} key
 * @returns {Promise<import('../db/repositories/mapPoolRepository.js').MapPoolWithMaps | null>}
 */
async function checkDelete(interaction, ctx, key) {
  requireGuildAdmin(interaction);
  const createdAt = interaction.message?.createdTimestamp ?? 0;
  const id = /^(\d{1,10})-[0-9a-z]{1,12}$/.exec(key ?? '')?.[1];
  const pool = id ? ctx.repos.mapPools.findById(interaction.guildId, Number(id)) : undefined;
  const expired = Date.now() - createdAt > CONFIRM_TIMEOUT_MS;
  if (expired || !pool || deleteKey(pool) !== key) {
    await interaction.update({
      embeds: [
        errorEmbed(
          expired ? 'Bu onayın süresi doldu.' : 'Bu havuz artık yok veya değişti.',
          'Gerekirse `/havuz sil` komutunu tekrar çalıştır.',
        ),
      ],
      components: [],
      allowedMentions: NO_MENTIONS,
    });
    return null;
  }
  return pool;
}

export const buttons = {
  /**
   * 🗑️ Sil: yetki ve havuz yeniden okunur.
   * @param {import('discord.js').ButtonInteraction} interaction
   * @param {import('../lib/commandLoader.js').CommandContext} ctx
   * @param {string | null} key
   */
  async 'sil-onayla'(interaction, ctx, key) {
    const pool = await checkDelete(interaction, ctx, key);
    if (!pool) return;
    const { name } = ctx.pools.remove({
      guildId: interaction.guildId,
      poolId: pool.id,
      actorId: interaction.user.id,
    });
    await interaction.update({
      embeds: [
        successEmbed('Havuz silindi', `**${escapeMarkdown(name)}** artık oylamaya çıkmayacak.`),
      ],
      components: [],
      allowedMentions: NO_MENTIONS,
    });
  },

  /**
   * ↩️ Vazgeç
   * @param {import('discord.js').ButtonInteraction} interaction
   */
  async 'sil-vazgec'(interaction) {
    requireGuildAdmin(interaction);
    await interaction.update({
      embeds: [infoEmbed(`${POOL_EMOJI} İşlem iptal edildi`, 'Havuz olduğu gibi duruyor.')],
      components: [],
      allowedMentions: NO_MENTIONS,
    });
  },

  /**
   * ◀️ ▶️ liste sayfası (yalnızca kullanana görünen mesajda).
   * @param {import('discord.js').ButtonInteraction} interaction
   * @param {import('../lib/commandLoader.js').CommandContext} ctx
   * @param {string | null} rawId
   */
  async sayfa(interaction, ctx, rawId) {
    requireGuildAdmin(interaction);
    const parsed = parsePageId(rawId, /^liste$/);
    await list(interaction, ctx, parsed?.page ?? 1, 'update');
  },
};

/**
 * Havuz önerileri: yönetici olmayana boş liste (havuz adları sızmasın). Değer havuz ID'si,
 * komut yine doğrular.
 * @param {import('discord.js').AutocompleteInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export function autocomplete(interaction, ctx) {
  if (!interaction.guildId || !isGuildAdmin(interaction.member)) return [];
  const text = String(interaction.options.getFocused() ?? '');
  return ctx.repos.mapPools.search(interaction.guildId, text).map((p) => ({
    name: `${p.name} · ELO ${p.elo}`,
    value: String(p.id),
  }));
}
