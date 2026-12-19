/**
 * /turnuva — turnuva yönetimi. Komut yalnızca girdiyi alır; iş kuralları tournamentService'te.
 * Yönetim işlemlerinde organizatör yetkisi her adımda (komut VE modal gönderimi) sunucu
 * tarafında `requireOrganizer` ile kontrol edilir.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  escapeMarkdown,
  InteractionContextType,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { EMOJI, TOURNAMENT_STATUS_BADGES } from '../lib/constants.js';
import { UserError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { successEmbed, tournamentAnnouncementEmbed } from '../lib/embeds.js';
import { requireOrganizer } from '../lib/permissions.js';
import { LEAVE_STATUSES, TOURNAMENT_LIMITS } from '../services/tournamentService.js';

/** Oluşturma modalının customId'si. Kimlik içermez: oluşturan her zaman formu gönderen kişidir. */
export const CREATE_MODAL_ID = 'turnuva:olustur';

/** Modal alanlarının customId'leri. */
export const CREATE_FIELDS = Object.freeze({
  name: 'ad',
  description: 'aciklama',
  maxParticipants: 'kontenjan',
  bestOf: 'format',
  rankRange: 'rank',
});

const NO_MENTIONS = Object.freeze({ parse: [] });

/**
 * Duyuru butonlarının customId'leri: `turnuva:katil:<id>`, `turnuva:ayril:<id>`.
 * Kimlik yalnızca hangi turnuva olduğunu söyler; yetki ve kayıt her basışta yeniden kontrol edilir.
 * @param {'katil' | 'ayril'} action
 * @param {number} tournamentId
 */
export const announcementButtonId = (action, tournamentId) => `turnuva:${action}:${tournamentId}`;

export const data = new SlashCommandBuilder()
  .setName('turnuva')
  .setDescription('osu! turnuvalarını yönetir')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('olustur')
      .setDescription('Yeni turnuva oluşturur ve kaydı açar (yalnızca organizatörler)'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('katil')
      .setDescription('Kaydı açık bir turnuvaya katılırsın (bağlı osu! hesabı gerekir)')
      .addIntegerOption((option) =>
        option
          .setName('turnuva')
          .setDescription('Katılacağın turnuva (yazmaya başla, listeden seç)')
          .setRequired(true)
          .setMinValue(1)
          .setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('ayril')
      .setDescription('Kaydı hâlâ açık olan bir turnuvadan ayrılırsın')
      .addIntegerOption((option) =>
        option
          .setName('turnuva')
          .setDescription('Ayrılacağın turnuva (yalnızca kayıtlı olduklarının listesi)')
          .setRequired(true)
          .setMinValue(1)
          .setAutocomplete(true),
      ),
  );

/**
 * Otomatik tamamlamada her alt komut hangi durumdaki turnuvaları önerir.
 * Yalnızca bu sunucunun turnuvaları listelenir (sorgu guild_id ile sınırlı).
 * @type {Readonly<Record<string, import('../db/repositories/tournamentRepository.js').TournamentStatus[]>>}
 */
const AUTOCOMPLETE_STATUSES = Object.freeze({
  katil: ['kayit_acik'],
});

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  switch (interaction.options.getSubcommand()) {
    case 'olustur':
      return olustur(interaction, ctx);
    case 'katil':
      return katil(interaction, ctx, interaction.options.getInteger('turnuva', true));
    case 'ayril':
      return ayril(interaction, ctx, interaction.options.getInteger('turnuva', true));
    default:
      throw new Error(`Bilinmeyen alt komut: ${interaction.options.getSubcommand()}`);
  }
}

/**
 * Turnuva önerileri: "🟢 Kış Kupası" → turnuva kimliği. Kullanıcı ID ezberlemez.
 * @param {import('discord.js').AutocompleteInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @returns {{ name: string, value: number }[]}
 */
export function autocomplete(interaction, ctx) {
  const subcommand = interaction.options.getSubcommand(false);
  const focused = interaction.options.getFocused(true);
  if (focused.name !== 'turnuva' || !interaction.guildId) return [];
  const query = String(focused.value ?? '');

  let tournaments;
  if (subcommand === 'ayril') {
    // Kişiye özel: yalnızca kayıtlı olduğu ve hâlâ ayrılabileceği turnuvalar.
    const player = ctx.repos.players.findByDiscordId(interaction.user.id);
    if (!player) return [];
    const needle = query.trim().toLocaleLowerCase('tr-TR');
    tournaments = ctx.repos.participants
      .listTournamentsOfPlayer(interaction.guildId, player.id, [...LEAVE_STATUSES])
      .filter((t) => t.name.toLocaleLowerCase('tr-TR').includes(needle));
  } else {
    const statuses = AUTOCOMPLETE_STATUSES[subcommand];
    if (!statuses) return [];
    tournaments = ctx.repos.tournaments.listForAutocomplete(interaction.guildId, statuses, query);
  }
  return tournaments.map((t) => ({
    name: `${TOURNAMENT_STATUS_BADGES[t.status]} · ${t.name}`,
    value: t.id,
  }));
}

/**
 * Duyuru butonları: `turnuva:katil:<id>`, `turnuva:ayril:<id>`. customId'deki kimlik yalnızca
 * hangi turnuva olduğunu söyler; işlemi yapan her zaman butona basan kişidir ve tüm kurallar
 * yeniden kontrol edilir.
 */
export const buttons = {
  katil: (interaction, ctx, rawId) => katil(interaction, ctx, parseTournamentId(rawId)),
  ayril: (interaction, ctx, rawId) => ayril(interaction, ctx, parseTournamentId(rawId)),
};

/**
 * @param {string | null} rawId customId'den gelen değer (güvenilmez)
 * @returns {number}
 * @throws {UserError}
 */
export function parseTournamentId(rawId) {
  if (!/^[1-9]\d{0,14}$/.test(rawId ?? '')) {
    throw new UserError('Bu buton geçersiz.', 'Turnuvanın güncel duyurusunu kullan.');
  }
  return Number(rawId);
}

/**
 * Katılma (komut ve buton ortak). Rank kontrolü osu! isteği gerektirebileceği için önce
 * "Lumia düşünüyor…" gösterilir. Yanıt yalnızca katılana görünür; duyurudaki sayı güncellenir.
 * @param {import('discord.js').ChatInputCommandInteraction | import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {number} tournamentId
 */
async function katil(interaction, ctx, tournamentId) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { tournament, participantCount } = await ctx.tournaments.join({
    guildId: interaction.guildId,
    discordId: interaction.user.id,
    tournamentId,
  });

  await interaction.editReply({
    embeds: [
      successEmbed(
        'Turnuvaya katıldın',
        [
          `${EMOJI.tournament} **${escapeMarkdown(tournament.name)}** turnuvasına kaydın alındı.`,
          `Kontenjan: **${participantCount} / ${tournament.maxParticipants}**`,
          '',
          'Turnuva başlayınca eşleşmeler bu kanalda duyurulacak.',
        ].join('\n'),
        { tournamentName: tournament.name },
      ),
    ],
    allowedMentions: NO_MENTIONS,
  });
  await refreshAnnouncement(interaction, tournament, participantCount);
}

/**
 * Ayrılma (komut ve buton ortak), tek tık: oyuncu yer varsa tekrar katılabildiği için
 * onay sorulmaz. Yalnızca veritabanı işi olduğundan defer gerekmez.
 * @param {import('discord.js').ChatInputCommandInteraction | import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {number} tournamentId
 */
async function ayril(interaction, ctx, tournamentId) {
  const { tournament, participantCount } = ctx.tournaments.leave({
    guildId: interaction.guildId,
    discordId: interaction.user.id,
    tournamentId,
  });

  await interaction.reply({
    embeds: [
      successEmbed(
        'Turnuvadan ayrıldın',
        [
          `${EMOJI.tournament} **${escapeMarkdown(tournament.name)}** turnuvasındaki kaydın silindi.`,
          `Kontenjan: **${participantCount} / ${tournament.maxParticipants}**`,
          '',
          `Fikrini değiştirirsen kayıt açıkken **${EMOJI.match} Katıl** ile yeniden katılabilirsin.`,
        ].join('\n'),
        { tournamentName: tournament.name },
      ),
    ],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
  await refreshAnnouncement(interaction, tournament, participantCount);
}

/**
 * Duyuru mesajını güncel katılımcı sayısı ve buton durumlarıyla yeniden çizer.
 * Başarısız olursa (mesaj silinmiş, kanala erişim yok) katılım geçerli kalır; yalnızca günlüğe yazılır.
 * @param {import('discord.js').RepliableInteraction} interaction
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {number} participantCount
 */
export async function refreshAnnouncement(interaction, tournament, participantCount) {
  const { announcementChannelId: channelId, announcementMessageId: messageId } = tournament;
  if (!channelId || !messageId) return;
  const payload = buildAnnouncement(tournament, participantCount);
  try {
    // Butona duyurunun üstünden basıldıysa mesaj elimizde; yoksa kanaldan bulunur.
    if (interaction.message?.id === messageId) {
      await interaction.message.edit(payload);
    } else {
      const channel = await interaction.client.channels.fetch(channelId);
      await channel.messages.edit(messageId, payload);
    }
  } catch (error) {
    logger.warn(
      { err: error, guildId: tournament.guildId, tournamentId: tournament.id },
      'Turnuva duyurusu güncellenemedi',
    );
  }
}

/** Modallar: `turnuva:olustur` → formu doğrula ve turnuvayı oluştur. */
export const modals = {
  olustur: (interaction, ctx) => olusturGonder(interaction, ctx),
};

/**
 * Discord modalında en fazla 5 alan olabilir; beşi de kullanılır.
 * @returns {ModalBuilder}
 */
export function buildCreateModal() {
  const { nameMax, descriptionMax, participantsMin, participantsMax } = TOURNAMENT_LIMITS;
  const input = (id, style, { required, max, placeholder }) =>
    new TextInputBuilder()
      .setCustomId(id)
      .setStyle(style)
      .setRequired(required)
      .setMaxLength(max)
      .setPlaceholder(placeholder);

  return new ModalBuilder()
    .setCustomId(CREATE_MODAL_ID)
    .setTitle(`${EMOJI.tournament} Yeni turnuva`)
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Turnuva adı')
        .setDescription(`En fazla ${nameMax} karakter`)
        .setTextInputComponent(
          input(CREATE_FIELDS.name, TextInputStyle.Short, {
            required: true,
            max: nameMax,
            placeholder: 'Kış Kupası 2026',
          }),
        ),
      new LabelBuilder()
        .setLabel('Açıklama (isteğe bağlı)')
        .setDescription(`En fazla ${descriptionMax} karakter`)
        .setTextInputComponent(
          input(CREATE_FIELDS.description, TextInputStyle.Paragraph, {
            required: false,
            max: descriptionMax,
            placeholder: '1v1 tek eleme, haftasonu maçları. Kurallar #kurallar kanalında.',
          }),
        ),
      new LabelBuilder()
        .setLabel('Kontenjan')
        .setDescription(`${participantsMin} ile ${participantsMax} arası oyuncu`)
        .setTextInputComponent(
          input(CREATE_FIELDS.maxParticipants, TextInputStyle.Short, {
            required: true,
            max: 2,
            placeholder: '16',
          }),
        ),
      new LabelBuilder()
        .setLabel('Maç formatı (isteğe bağlı)')
        .setDescription('BO1, BO3, BO5 … BO13; boş bırakılırsa BO1')
        .setTextInputComponent(
          input(CREATE_FIELDS.bestOf, TextInputStyle.Short, {
            required: false,
            max: 5,
            placeholder: 'BO5',
          }),
        ),
      new LabelBuilder()
        .setLabel('Rank aralığı (isteğe bağlı)')
        .setDescription('En iyi-en kötü global rank; boş bırakılırsa sınır yok')
        .setTextInputComponent(
          input(CREATE_FIELDS.rankRange, TextInputStyle.Short, {
            required: false,
            max: 30,
            placeholder: '1000-50000',
          }),
        ),
    );
}

/**
 * Duyuru mesajının tamamı: embed + ⚔️ Katıl / 🚪 Ayrıl. Turnuvanın durumundan ve katılımcı
 * sayısından üretilir; katılım değişince aynı fonksiyonla mesaj güncellenir.
 * - Katıl: yalnızca kayıt açıkken ve kontenjan dolu değilken etkin.
 * - Ayrıl: yalnızca kayıt açıkken etkin.
 * Kullanılamayan buton gizlenmez, devre dışı gösterilir.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {number} participantCount
 */
export function buildAnnouncement(tournament, participantCount) {
  const open = tournament.status === 'kayit_acik';
  const full = participantCount >= tournament.maxParticipants;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(announcementButtonId('katil', tournament.id))
      .setStyle(ButtonStyle.Primary)
      .setEmoji(EMOJI.match)
      .setLabel(open && full ? 'Kontenjan dolu' : 'Katıl')
      .setDisabled(!open || full),
    new ButtonBuilder()
      .setCustomId(announcementButtonId('ayril', tournament.id))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🚪')
      .setLabel('Ayrıl')
      .setDisabled(!open),
  );
  return {
    embeds: [tournamentAnnouncementEmbed(tournament, participantCount)],
    components: [row],
    allowedMentions: NO_MENTIONS,
  };
}

/**
 * Adım 1: yetkiyi kontrol eder ve formu açar. Modal açılmadan önce defer yapılamaz;
 * yalnızca hızlı bir veritabanı okuması yapılır.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function olustur(interaction, ctx) {
  requireOrganizer(interaction, ctx.repos.guildSettings.get(interaction.guildId));
  await interaction.showModal(buildCreateModal());
}

/**
 * Adım 2: form gönderildi. Yetki YENİDEN kontrol edilir (form açıkken rol alınmış olabilir).
 * Duyuru, formun herkese açık yanıtı olarak kanala gider (botun kanala ayrıca yazma izni
 * gerekmez); mesajın yeri canlı güncelleme için saklanır. Organizatör ayrıca gizli onay alır.
 * @param {import('discord.js').ModalSubmitInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function olusturGonder(interaction, ctx) {
  requireOrganizer(interaction, ctx.repos.guildSettings.get(interaction.guildId));

  const value = (id) => interaction.fields.getTextInputValue(id) ?? '';
  const tournament = ctx.tournaments.create({
    guildId: interaction.guildId,
    actorId: interaction.user.id,
    form: {
      name: value(CREATE_FIELDS.name),
      description: value(CREATE_FIELDS.description),
      maxParticipants: value(CREATE_FIELDS.maxParticipants),
      bestOf: value(CREATE_FIELDS.bestOf),
      rankRange: value(CREATE_FIELDS.rankRange),
    },
  });

  const response = await interaction.reply({
    ...buildAnnouncement(tournament, 0),
    withResponse: true,
  });
  const message = response?.resource?.message;
  if (message) {
    ctx.tournaments.attachAnnouncement({
      guildId: interaction.guildId,
      tournamentId: tournament.id,
      channelId: message.channelId,
      messageId: message.id,
    });
  }

  await interaction.followUp({
    embeds: [
      successEmbed(
        'Turnuva oluşturuldu',
        `Duyuru bu kanala gönderildi. Oyuncular duyurudaki **${EMOJI.match} Katıl** butonuyla kayıt olabilir.`,
        { tournamentName: tournament.name },
      ),
    ],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
}
