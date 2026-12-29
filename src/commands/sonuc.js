/**
 * /sonuc — turnuva maç sonuçları. Komut yalnızca girdiyi alır; kimin neyi yapabileceği
 * `matchResultService` içinde, maç okunduktan sonra sunucu tarafında kontrol edilir.
 *
 * - `bildir`: oyuncu bildirir → kanala mesaj, rakibe ✅ Onayla / ⚠️ İtiraz et. Maçta oynamayan
 *   turnuva yöneticisi bildirirse sonuç doğrudan kesinleşir.
 * - `duzelt`: yalnızca turnuva yöneticisi; sebep zorunlu, onay butonu (5 dk). İtirazı çözmek için de.
 *
 * Final kesinleşince kanala şampiyon duyurusu gider ve turnuva duyurusu ⚪ Tamamlandı olur.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  escapeMarkdown,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import { refreshAnnouncement } from '../lib/announcements.js';
import { EMOJI } from '../lib/constants.js';
import {
  championEmbed,
  correctionConfirmEmbed,
  errorEmbed,
  infoEmbed,
  matchConfirmedEmbed,
  matchDisputedEmbed,
  matchReportedEmbed,
  matchScoreLine,
  successEmbed,
} from '../lib/embeds.js';
import { UserError } from '../lib/errors.js';
import { actorOf, isGuildAdmin } from '../lib/permissions.js';
import { matchLabel, REASON_MAX } from '../services/matchResultService.js';

const NO_MENTIONS = Object.freeze({ parse: [] });

/** Bildirim mesajında yalnızca rakip; itirazda yalnızca turnuvayı açan kişi bildirim alır. */
const mentionOnly = (userId) => ({ parse: [], users: userId ? [userId] : [] });

const matchOption = (description) => (option) =>
  option
    .setName('mac')
    .setDescription(description)
    .setRequired(true)
    .setMinValue(1)
    .setAutocomplete(true);
const scoreOption = (option) =>
  option
    .setName('skor')
    .setDescription('Maçtaki sırayla: 1. oyuncu-2. oyuncu (ör. 3-1); kazanan skordan anlaşılır')
    .setRequired(true)
    .setMinLength(3)
    .setMaxLength(7);

/** Turnuva özelliği: `TOURNAMENTS_ENABLED=true` değilse komut yüklenmez (Faz 7 kararı). */
export const feature = 'turnuva';

export const data = new SlashCommandBuilder()
  .setName('sonuc')
  .setDescription('Turnuva maç sonuçlarını bildirir ve düzeltir')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('bildir')
      .setDescription('Maç sonucunu bildirir; rakibin onayıyla kesinleşir')
      .addIntegerOption(matchOption('Maç (yazmaya başla; kendi maçların listelenir)'))
      .addStringOption(scoreOption),
  )
  .addSubcommand((sub) =>
    sub
      .setName('duzelt')
      .setDescription('Sonucu düzeltir veya itirazı çözer; onay ister (turnuvayı açan kişi)')
      .addIntegerOption(matchOption('Düzeltilecek maç (yönettiğin turnuvaların maçları)'))
      .addStringOption(scoreOption)
      .addStringOption((option) =>
        option
          .setName('sebep')
          .setDescription('Oyuncuların göreceği düzeltme sebebi (en fazla 200 karakter)')
          .setRequired(true)
          .setMinLength(1)
          .setMaxLength(REASON_MAX),
      ),
  );

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  switch (interaction.options.getSubcommand()) {
    case 'bildir':
      return bildir(interaction, ctx);
    case 'duzelt':
      return duzelt(interaction, ctx);
    default:
      throw new Error(`Bilinmeyen alt komut: ${interaction.options.getSubcommand()}`);
  }
}

/**
 * Maç önerileri: "Kış Kupası · Yarı Final · Maç 1 · a vs b (Bekliyor)" → maç kimliği.
 * @param {import('discord.js').AutocompleteInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export function autocomplete(interaction, ctx) {
  const focused = interaction.options.getFocused(true);
  const mode = interaction.options.getSubcommand(false);
  if (focused.name !== 'mac' || !interaction.guildId || !['bildir', 'duzelt'].includes(mode)) {
    return [];
  }
  return ctx.results.suggestMatches({
    guildId: interaction.guildId,
    actorId: interaction.user.id,
    isAdmin: isGuildAdmin(interaction.member),
    mode,
    query: String(focused.value ?? ''),
  });
}

/** Butonlar: `sonuc:onayla:<bildirimId>`, `sonuc:itiraz:<bildirimId>`, düzeltme onayı. */
export const buttons = {
  onayla: (interaction, ctx, rawId) => yanitla(interaction, ctx, parseReportId(rawId), 'onayla'),
  itiraz: (interaction, ctx, rawId) => yanitla(interaction, ctx, parseReportId(rawId), 'itiraz'),
  'duzelt-onayla': (interaction, ctx, token) => duzeltOnayla(interaction, ctx, token),
  'duzelt-vazgec': (interaction, ctx, token) => duzeltVazgec(interaction, ctx, token),
};

/**
 * @param {string | null} rawId customId'den gelen değer (güvenilmez)
 * @returns {number}
 */
export function parseReportId(rawId) {
  if (!/^[1-9]\d{0,14}$/.test(rawId ?? '')) {
    throw new UserError('Bu buton geçersiz.', 'Maçın güncel durumunu `/eslesmeler` ile gör.');
  }
  return Number(rawId);
}

/**
 * Bildirim mesajının butonları (rakip için): ✅ Onayla (Success) / ⚠️ İtiraz et (Danger).
 * @param {number} reportId
 */
export function reportButtons(reportId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`sonuc:onayla:${reportId}`)
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJI.success)
      .setLabel('Onayla'),
    new ButtonBuilder()
      .setCustomId(`sonuc:itiraz:${reportId}`)
      .setStyle(ButtonStyle.Danger)
      .setEmoji(EMOJI.warning)
      .setLabel('İtiraz et'),
  );
}

/**
 * Kesinleşen sonucun kanal embed'i (sıradaki maçla birlikte).
 * @param {import('../services/matchResultService.js').ResultOutcome} outcome
 * @param {{ title?: string, notes?: string[] }} [extra]
 */
function confirmedEmbed(outcome, extra = {}) {
  const { match, nextMatch, rounds } = outcome;
  return matchConfirmedEmbed({
    ...outcome,
    label: matchLabel(match, rounds),
    nextLabel: nextMatch ? matchLabel(nextMatch, rounds) : null,
    title: extra.title,
    notes: extra.notes,
  });
}

/**
 * Turnuva tamamlandıysa (veya final düzeltmesiyle şampiyon değiştiyse) şampiyon duyurusu ve
 * turnuva duyurusunun güncellenmesi.
 * @param {import('discord.js').RepliableInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {import('../services/matchResultService.js').ResultOutcome} outcome
 * @param {boolean} championChanged
 */
async function announceChampion(interaction, ctx, outcome, championChanged) {
  const { tournament, champion, match } = outcome;
  if (!champion || !(outcome.tournamentFinished || championChanged)) return;
  const participantCount = ctx.repos.participants.count(tournament.guildId, tournament.id);
  await interaction.followUp({
    embeds: [championEmbed(tournament, { champion, final: match, participantCount })],
    allowedMentions: NO_MENTIONS,
  });
  if (outcome.tournamentFinished) {
    await refreshAnnouncement(interaction, tournament, participantCount);
  }
}

/**
 * /sonuc bildir. Bildirim kanala gider (rakip görsün ve onaylasın); hatalar yalnızca bildirene.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function bildir(interaction, ctx) {
  const actor = actorOf(interaction);
  const outcome = ctx.results.report({
    guildId: interaction.guildId,
    actorId: actor.id,
    isAdmin: actor.isAdmin,
    matchId: interaction.options.getInteger('mac', true),
    score: interaction.options.getString('skor', true),
  });

  if (outcome.kind === 'bildirildi') {
    const { match, rounds, reportId, opponentDiscordId } = outcome;
    const report = ctx.repos.matchReports.findById(interaction.guildId, reportId);
    const winnerName = report.winnerId === match.player1Id ? match.player1Name : match.player2Name;
    const p1Won = report.winnerId === match.player1Id;
    await interaction.reply({
      embeds: [
        matchReportedEmbed({
          match,
          label: matchLabel(match, rounds),
          result: {
            player1Score: p1Won ? report.winnerScore : report.loserScore,
            player2Score: p1Won ? report.loserScore : report.winnerScore,
            winnerName: winnerName ?? '?',
          },
          reporterId: actor.id,
          opponentId: opponentDiscordId,
        }),
      ],
      components: [reportButtons(reportId)],
      allowedMentions: mentionOnly(opponentDiscordId),
    });
    return;
  }

  if (outcome.kind === 'itiraz') {
    await interaction.reply({
      embeds: [
        matchDisputedEmbed({
          match: outcome.match,
          label: matchLabel(outcome.match, outcome.rounds),
          actorId: actor.id,
          managerId: outcome.tournament.createdBy,
          counter: true,
        }),
      ],
      allowedMentions: mentionOnly(outcome.tournament.createdBy),
    });
    return;
  }

  // kesinlesti: yönetici bildirdi veya rakip aynı sonucu bildirdi.
  await interaction.reply({
    embeds: [confirmedEmbed(outcome, { title: 'Sonuç kaydedildi' })],
    allowedMentions: NO_MENTIONS,
  });
  await announceChampion(interaction, ctx, outcome, false);
}

/**
 * ✅ Onayla / ⚠️ İtiraz et. Basan kişi ve maç her basışta yeniden kontrol edilir. Başarılıysa
 * kanaldaki bildirim mesajı yeni durumla değiştirilir ve butonlar kaldırılır.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {number} reportId
 * @param {'onayla' | 'itiraz'} action
 */
async function yanitla(interaction, ctx, reportId, action) {
  const actor = actorOf(interaction);
  const outcome = ctx.results.respond({
    guildId: interaction.guildId,
    actorId: actor.id,
    isAdmin: actor.isAdmin,
    reportId,
    action,
  });

  if (outcome.kind === 'itiraz') {
    const label = matchLabel(outcome.match, outcome.rounds);
    await interaction.update({
      embeds: [
        matchDisputedEmbed({
          match: outcome.match,
          label,
          actorId: actor.id,
          managerId: outcome.tournament.createdBy,
        }),
      ],
      components: [],
      allowedMentions: NO_MENTIONS,
    });
    // Mesaj düzenlemesi bildirim göndermez: turnuvayı açan kişiye ayrı, kısa bir mesajla haber verilir.
    await interaction.followUp({
      content: `<@${outcome.tournament.createdBy}> ${EMOJI.warning} **${escapeMarkdown(label)}** sonucuna itiraz edildi; karar senin.`,
      allowedMentions: mentionOnly(outcome.tournament.createdBy),
    });
    return;
  }

  await interaction.update({
    embeds: [confirmedEmbed(outcome)],
    components: [],
    allowedMentions: NO_MENTIONS,
  });
  await announceChampion(interaction, ctx, outcome, false);
}

/**
 * /sonuc duzelt 1. adım: ne olacağını açıklar; ✅ Düzelt (Success) / ↩️ Vazgeç (Secondary), 5 dk.
 * Yeni skor ve sebep sunucuda bekleyen onayda tutulur; butonda yalnızca rastgele anahtar vardır.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function duzelt(interaction, ctx) {
  const actor = actorOf(interaction);
  const pending = ctx.results.prepareCorrection({
    guildId: interaction.guildId,
    actorId: actor.id,
    isAdmin: actor.isAdmin,
    matchId: interaction.options.getInteger('mac', true),
    score: interaction.options.getString('skor', true),
    reason: interaction.options.getString('sebep', true),
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`sonuc:duzelt-onayla:${pending.token}`)
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJI.success)
      .setLabel('Düzelt'),
    new ButtonBuilder()
      .setCustomId(`sonuc:duzelt-vazgec:${pending.token}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('↩️')
      .setLabel('Vazgeç'),
  );
  await interaction.reply({
    embeds: [
      correctionConfirmEmbed({
        match: pending.match,
        label: matchLabel(pending.match, pending.rounds),
        result: pending.result,
        reason: pending.reason,
        expiresAt: pending.expiresAt,
      }),
    ],
    components: [row],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * /sonuc duzelt 2. adım. Yetki ve maçın değişmediği YENİDEN kontrol edilir. Onay mesajı sonuçla
 * değiştirilir; kanala düzeltme duyurusu (eski sonuç + sebep) gider.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {string | null} token
 */
async function duzeltOnayla(interaction, ctx, token) {
  let outcome;
  try {
    const actor = actorOf(interaction);
    outcome = ctx.results.confirmCorrection({
      guildId: interaction.guildId,
      actorId: actor.id,
      isAdmin: actor.isAdmin,
      token: token ?? '',
    });
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    await interaction.update({
      embeds: [errorEmbed(error.what, error.next)],
      components: [],
      allowedMentions: NO_MENTIONS,
    });
    return;
  }

  const { match, previous, reason } = outcome;
  await interaction.update({
    embeds: [
      successEmbed('Sonuç düzeltildi', 'Kanala düzeltme duyurusu yapıldı.', {
        tournamentName: match.tournamentName,
      }),
    ],
    components: [],
    allowedMentions: NO_MENTIONS,
  });
  const notes = [
    previous.winnerId === null
      ? 'Önceki durum: kesin sonuç yoktu (bildirim/itiraz).'
      : `Önceki sonuç: ${matchScoreLine(match, previous)}`,
    `**Sebep:** ${escapeMarkdown(reason)}`,
    `**Düzelten:** <@${interaction.user.id}>`,
  ];
  await interaction.followUp({
    embeds: [confirmedEmbed(outcome, { title: 'Sonuç düzeltildi', notes })],
    allowedMentions: NO_MENTIONS,
  });
  const championChanged =
    previous.winnerId !== null &&
    previous.winnerId !== match.winnerId &&
    match.nextMatchId === null;
  await announceChampion(interaction, ctx, outcome, championChanged);
}

/**
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {string | null} token
 */
async function duzeltVazgec(interaction, ctx, token) {
  ctx.results.discardCorrection({ actorId: interaction.user.id, token: token ?? '' });
  await interaction.update({
    embeds: [infoEmbed('Düzeltme vazgeçildi', 'Maç sonucu olduğu gibi duruyor.')],
    components: [],
    allowedMentions: NO_MENTIONS,
  });
}
