/**
 * /turnuva — turnuva yönetimi. Komut yalnızca girdiyi alır; iş kuralları tournamentService'te.
 * Yönetim işlemlerinde organizatör yetkisi her adımda (komut VE modal gönderimi) sunucu
 * tarafında `requireOrganizer` ile kontrol edilir.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  InteractionContextType,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { EMOJI } from '../lib/constants.js';
import { infoEmbed, successEmbed, tournamentAnnouncementEmbed } from '../lib/embeds.js';
import { requireOrganizer } from '../lib/permissions.js';
import { TOURNAMENT_LIMITS } from '../services/tournamentService.js';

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
  );

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
export async function execute(interaction, ctx) {
  switch (interaction.options.getSubcommand()) {
    case 'olustur':
      return olustur(interaction, ctx);
    default:
      throw new Error(`Bilinmeyen alt komut: ${interaction.options.getSubcommand()}`);
  }
}

/**
 * Duyuru butonları. GEÇİCİ: katılma/ayrılma kuralları Faz 5 görev 4 ve 5'te yazılacak;
 * o zamana kadar basan kişi bilgilendirilir (bot asla sessiz kalmaz).
 */
export const buttons = {
  katil: (interaction) => notReadyYet(interaction),
  ayril: (interaction) => notReadyYet(interaction),
};

/** @param {import('discord.js').ButtonInteraction} interaction */
async function notReadyYet(interaction) {
  await interaction.reply({
    embeds: [
      infoEmbed(
        'Kayıt butonları henüz hazır değil',
        'Katılma ve ayrılma bir sonraki güncellemeyle açılacak. Duyuru mesajı yerinde kalacak; o zaman buradan katılabilirsin.',
      ),
    ],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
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
