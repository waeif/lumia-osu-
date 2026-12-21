/**
 * /eslesmeler [turnuva] [tur] — tek eleme ağacı, tur tur (yalnızca soran görür).
 * Sunucuda tek devam eden turnuva varsa `turnuva` boş bırakılabilir. Kişinin kendi maçı `▶` ile
 * işaretlenir; ağaç uzunsa (ör. 64 kişi) turlar sayfalara bölünür, ◀️ ▶️ ile gezilir.
 * Yalnızca veritabanı okuması yapıldığından defer gerekmez.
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
import { TOURNAMENT_STATUS_BADGES } from '../lib/constants.js';
import { bracketEmbed, bracketPages } from '../lib/embeds.js';
import { UserError } from '../lib/errors.js';
import { roundName } from '../services/bracket.js';
import { matchLabel } from '../services/matchResultService.js';

const NO_MENTIONS = Object.freeze({ parse: [] });

/** 64 kişilik turnuvada 6 tur olur. */
const MAX_ROUND = 6;

/** Turnuva özelliği: `TOURNAMENTS_ENABLED=true` değilse komut yüklenmez (Faz 7 kararı). */
export const feature = 'turnuva';

export const data = new SlashCommandBuilder()
  .setName('eslesmeler')
  .setDescription('Turnuvanın eşleşme ağacını tur tur gösterir; senin maçın işaretli')
  .setContexts(InteractionContextType.Guild)
  .addIntegerOption((option) =>
    option
      .setName('turnuva')
      .setDescription('Turnuva (tek devam eden turnuva varsa boş bırakabilirsin)')
      .setMinValue(1)
      .setAutocomplete(true),
  )
  .addIntegerOption((option) =>
    option
      .setName('tur')
      .setDescription('Gösterilecek tur (1 = ilk tur; boş bırakılırsa şu an oynanan tur)')
      .setMinValue(1)
      .setMaxValue(MAX_ROUND),
  );

/**
 * Eşleşmesi olabilecek turnuvalar (başlamış, bitmiş veya iptal edilmiş).
 * @param {import('discord.js').AutocompleteInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export function autocomplete(interaction, ctx) {
  const focused = interaction.options.getFocused(true);
  if (focused.name !== 'turnuva' || !interaction.guildId) return [];
  return ctx.repos.tournaments
    .listForAutocomplete(
      interaction.guildId,
      ['devam_ediyor', 'tamamlandi', 'iptal'],
      String(focused.value ?? ''),
    )
    .map((t) => ({ name: `${TOURNAMENT_STATUS_BADGES[t.status]} · ${t.name}`, value: t.id }));
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  const payload = buildBracketPage(ctx, {
    guildId: interaction.guildId,
    viewerId: interaction.user.id,
    tournamentId: interaction.options.getInteger('turnuva'),
    round: interaction.options.getInteger('tur'),
  });
  await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
}

/** Sayfa butonu: `eslesmeler:sayfa:<turnuvaId>-<sayfa>`. */
export const pageButtonId = (tournamentId, page) => `eslesmeler:sayfa:${tournamentId}-${page}`;

export const buttons = {
  /** Aynı gizli mesaj yeni sayfayla güncellenir. Kimlik güvenilmez: sayfa sınırlanır. */
  sayfa: async (interaction, ctx, rawId) => {
    const match = /^([1-9]\d{0,14})-(\d{1,2})$/.exec(rawId ?? '');
    if (!match) {
      throw new UserError('Bu buton geçersiz.', '`/eslesmeler` komutunu tekrar çalıştır.');
    }
    await interaction.update(
      buildBracketPage(ctx, {
        guildId: interaction.guildId,
        viewerId: interaction.user.id,
        tournamentId: Number(match[1]),
        page: Number(match[2]),
      }),
    );
  },
};

/**
 * Kişinin sıradaki (kesinleşmemiş) maçı: "Yarı Final · Maç 1 — rakibin **X**".
 * @param {import('../db/repositories/matchRepository.js').MatchDetail[]} matches
 * @param {number} rounds
 * @param {number | null} playerId
 * @returns {string | null}
 */
export function ownMatchLine(matches, rounds, playerId) {
  if (playerId === null) return null;
  const own = matches.find(
    (m) =>
      ['bekliyor', 'bildirildi', 'itiraz'].includes(m.status) &&
      (m.player1Id === playerId || m.player2Id === playerId),
  );
  if (!own) return null;
  const opponentId = own.player1Id === playerId ? own.player2Id : own.player1Id;
  const opponent = own.player1Id === playerId ? own.player2Name : own.player1Name;
  return `**${matchLabel(own, rounds)}** — ${
    opponentId === null ? 'rakibin bekleniyor' : `rakibin **${escapeMarkdown(opponent ?? '?')}**`
  }`;
}

/**
 * Mesajın tamamı: embed + ◀️ Önceki / Sonraki ▶️ (tek sayfada ikisi de devre dışı).
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {{ guildId: string, viewerId: string, tournamentId: number | null, round?: number | null, page?: number }} input
 */
export function buildBracketPage(ctx, { guildId, viewerId, tournamentId, round = null, page }) {
  const { tournament, matches, rounds, current, viewerPlayerId } = ctx.results.getBracket({
    guildId,
    tournamentId,
    viewerId,
  });
  if (round !== null && round > rounds) {
    throw new UserError(
      `Bu turnuva ${rounds} turlu; ${round}. tur yok.`,
      `**tur** için 1 ile ${rounds} arasında bir sayı yaz (${rounds}. tur: ${roundName(rounds, rounds)}).`,
    );
  }
  const pages = bracketPages(matches, rounds, viewerPlayerId);
  const wanted = round ?? current;
  const index =
    page !== undefined
      ? Math.min(Math.max(page, 1), pages.length) - 1
      : Math.max(
          0,
          pages.findIndex((p) => p.rounds.includes(wanted)),
        );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(pageButtonId(tournament.id, index))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('◀️')
      .setLabel('Önceki')
      .setDisabled(index <= 0),
    new ButtonBuilder()
      .setCustomId(pageButtonId(tournament.id, index + 2))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('▶️')
      .setLabel('Sonraki')
      .setDisabled(index >= pages.length - 1),
  );
  return {
    embeds: [
      bracketEmbed(tournament, {
        page: pages[index],
        pageNumber: index + 1,
        pageCount: pages.length,
        rounds,
        current,
        ownMatchLine: ownMatchLine(matches, rounds, viewerPlayerId),
      }),
    ],
    components: [row],
    allowedMentions: NO_MENTIONS,
  };
}
