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
import { buildAnnouncement, refreshAnnouncement } from '../lib/announcements.js';
import { participantListEmbed, successEmbed, tournamentInfoEmbed } from '../lib/embeds.js';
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

/** Discord'un sayfa seçeneği ve buton kimliği için üst sınır (64 kişilik turnuvada en fazla 7 sayfa). */
const MAX_PAGE = 99;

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
  )
  .addSubcommand((sub) =>
    sub
      .setName('katilimcilar')
      .setDescription('Turnuvanın katılımcı listesini gösterir (sayfa başına 10)')
      .addIntegerOption((option) =>
        option
          .setName('turnuva')
          .setDescription('Listesini görmek istediğin turnuva')
          .setRequired(true)
          .setMinValue(1)
          .setAutocomplete(true),
      )
      .addIntegerOption((option) =>
        option
          .setName('sayfa')
          .setDescription('Sayfa numarası (boş bırakılırsa 1)')
          .setMinValue(1)
          .setMaxValue(MAX_PAGE),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('kayit-kapat')
      .setDescription('Turnuvanın kaydını kapatır; artık katılım olmaz (yalnızca organizatörler)')
      .addIntegerOption((option) =>
        option
          .setName('turnuva')
          .setDescription('Kaydını kapatacağın turnuva (yalnızca kaydı açık olanlar)')
          .setRequired(true)
          .setMinValue(1)
          .setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('bilgi')
      .setDescription('Turnuvanın durumunu, kontenjanını ve kurallarını gösterir')
      .addIntegerOption((option) =>
        option
          .setName('turnuva')
          .setDescription('Bilgisini görmek istediğin turnuva')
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
  'kayit-kapat': ['kayit_acik'],
  katilimcilar: ['kayit_acik', 'kayit_kapali', 'devam_ediyor', 'tamamlandi', 'iptal'],
  bilgi: ['kayit_acik', 'kayit_kapali', 'devam_ediyor', 'tamamlandi', 'iptal'],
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
    case 'kayit-kapat':
      return kayitKapat(interaction, ctx, interaction.options.getInteger('turnuva', true));
    case 'bilgi':
      return bilgi(interaction, ctx, interaction.options.getInteger('turnuva', true));
    case 'katilimcilar':
      return katilimcilar(interaction, ctx, {
        tournamentId: interaction.options.getInteger('turnuva', true),
        page: interaction.options.getInteger('sayfa') ?? 1,
      });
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
  sayfa: (interaction, ctx, rawId) => katilimcilar(interaction, ctx, parsePageButtonId(rawId)),
};

/**
 * Sayfa butonunun kimlik kısmı: `<turnuvaId>-<sayfa>` (ör. `turnuva:sayfa:12-2`).
 * @param {number} tournamentId
 * @param {number} page Hedef sayfa (devre dışı butonlarda 0 veya son+1 olabilir; hiç basılamaz)
 */
export const pageButtonId = (tournamentId, page) => `turnuva:sayfa:${tournamentId}-${page}`;

/**
 * @param {string | null} rawId customId'den gelen değer (güvenilmez; sayfa servis katmanında sınırlanır)
 * @returns {{ tournamentId: number, page: number }}
 * @throws {UserError}
 */
export function parsePageButtonId(rawId) {
  const match = /^([1-9]\d{0,14})-(\d{1,2})$/.exec(rawId ?? '');
  if (!match) {
    throw new UserError('Bu buton geçersiz.', '`/turnuva katilimcilar` komutunu tekrar çalıştır.');
  }
  return { tournamentId: Number(match[1]), page: Number(match[2]) };
}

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
 * Kaydı kapatır. Organizatör yetkisi her çağrıda sunucu tarafında kontrol edilir. Onay sorulmaz
 * (docs/komutlar.md); organizatör gizli bir onay mesajı alır, kanaldaki duyuruda Katıl ve Ayrıl
 * devre dışı kalır ve durum 🟡 Kayıt kapalı olur.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {number} tournamentId
 */
async function kayitKapat(interaction, ctx, tournamentId) {
  requireOrganizer(interaction, ctx.repos.guildSettings.get(interaction.guildId));
  const { tournament, participantCount } = ctx.tournaments.closeRegistration({
    guildId: interaction.guildId,
    actorId: interaction.user.id,
    tournamentId,
  });

  await interaction.reply({
    embeds: [
      successEmbed(
        'Kayıt kapatıldı',
        [
          `${EMOJI.tournament} **${escapeMarkdown(tournament.name)}** artık yeni katılım almıyor.`,
          `Katılımcı: **${participantCount} / ${tournament.maxParticipants}**`,
          '',
          participantCount >= 2
            ? 'Hazır olduğunda turnuvayı `/turnuva baslat` ile başlatabilirsin.'
            : `${EMOJI.warning} Başlatmak için en az 2 katılımcı gerekir; gerekirse turnuvayı \`/turnuva iptal\` ile iptal edebilirsin.`,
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
 * Turnuva bilgisi (yalnızca soran görür). 👤 Katılımcılar butonu aynı mesajı listenin
 * 1. sayfasıyla değiştirir. Yalnızca veritabanı okuması olduğundan defer gerekmez.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {number} tournamentId
 */
async function bilgi(interaction, ctx, tournamentId) {
  const { tournament, participantCount } = ctx.tournaments.getInfo({
    guildId: interaction.guildId,
    tournamentId,
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(pageButtonId(tournament.id, 1))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(EMOJI.player)
      .setLabel('Katılımcılar'),
  );
  await interaction.reply({
    embeds: [tournamentInfoEmbed(tournament, participantCount)],
    components: [row],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * Katılımcı listesi (komut ve sayfa butonları ortak). Yalnızca isteyen kişi görür.
 * Komutta yeni gizli mesaj gönderilir; ◀️ ▶️ butonunda aynı mesaj yeni sayfayla güncellenir.
 * Yalnızca veritabanı okuması olduğundan defer gerekmez.
 * @param {import('discord.js').ChatInputCommandInteraction | import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {{ tournamentId: number, page: number }} target
 */
async function katilimcilar(interaction, ctx, { tournamentId, page }) {
  const result = ctx.tournaments.listParticipants({
    guildId: interaction.guildId,
    tournamentId,
    page,
  });
  const payload = buildParticipantPage(result.tournament, result.page);
  if (interaction.isButton?.()) {
    await interaction.update(payload);
  } else {
    await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
  }
}

/**
 * Liste mesajı: embed + ◀️ Önceki / Sonraki ▶️ (gezinme: Secondary). İlk/son sayfada ilgili buton
 * gizlenmez, devre dışı gösterilir.
 * @param {import('../db/repositories/tournamentRepository.js').Tournament} tournament
 * @param {import('../db/pagination.js').Page<import('../db/repositories/participantRepository.js').ParticipantRow> & { pageCount: number }} page
 */
export function buildParticipantPage(tournament, page) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(pageButtonId(tournament.id, page.page - 1))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('◀️')
      .setLabel('Önceki')
      .setDisabled(page.page <= 1),
    new ButtonBuilder()
      .setCustomId(pageButtonId(tournament.id, page.page + 1))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('▶️')
      .setLabel('Sonraki')
      .setDisabled(page.page >= page.pageCount),
  );
  return {
    embeds: [participantListEmbed(tournament, page)],
    components: [row],
    allowedMentions: NO_MENTIONS,
  };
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
