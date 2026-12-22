/**
 * /turnuva — turnuva yönetimi. Komut yalnızca girdiyi alır; iş kuralları tournamentService'te.
 * Organizatör rolü yoktur: osu! hesabı bağlı herkes turnuva açabilir; turnuvayı yalnızca açan kişi
 * ve sunucu yöneticileri yönetir. Yönetim yetkisi her adımda (komut VE onay butonu) servis
 * katmanında, turnuva okunduktan sonra sunucu tarafında kontrol edilir; "Sunucuyu Yönet" izni
 * her etkileşimde `actorOf` ile yeniden okunur.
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
import { CONFIRM_TIMEOUT_MS, EMOJI, TOURNAMENT_STATUS_BADGES } from '../lib/constants.js';
import { UserError } from '../lib/errors.js';
import { buildAnnouncement, refreshAnnouncement } from '../lib/announcements.js';
import {
  errorEmbed,
  infoEmbed,
  participantListEmbed,
  successEmbed,
  tournamentCancelledEmbed,
  tournamentInfoEmbed,
  tournamentStartedEmbed,
  warningEmbed,
} from '../lib/embeds.js';
import { actorOf, isGuildAdmin } from '../lib/permissions.js';
import { foldForSearch } from '../lib/searchText.js';
import {
  CANCELLABLE_STATUSES,
  LEAVE_STATUSES,
  START_STATUSES,
  TOURNAMENT_LIMITS,
} from '../services/tournamentService.js';
import { roundName } from '../services/bracket.js';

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

/** Turnuva özelliği: `TOURNAMENTS_ENABLED=true` değilse komut yüklenmez (Faz 7 kararı). */
export const feature = 'turnuva';

export const data = new SlashCommandBuilder()
  .setName('turnuva')
  .setDescription('osu! turnuvalarını yönetir')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('olustur')
      .setDescription('Yeni turnuva açar ve kaydı başlatır (bağlı osu! hesabı gerekir)'),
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
      .setDescription('Turnuvanın kaydını kapatır; artık katılım olmaz (turnuvayı açan kişi)')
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
      .setName('baslat')
      .setDescription('Turnuvayı başlatır ve eşleşmeleri üretir; onay ister (turnuvayı açan kişi)')
      .addIntegerOption((option) =>
        option
          .setName('turnuva')
          .setDescription('Başlatılacak turnuva (kaydı açık veya kapalı olanlar)')
          .setRequired(true)
          .setMinValue(1)
          .setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('iptal')
      .setDescription('Turnuvayı iptal eder; onay ister, geri alınamaz (turnuvayı açan kişi)')
      .addIntegerOption((option) =>
        option
          .setName('turnuva')
          .setDescription('İptal edilecek turnuva (yalnızca bitmemiş olanlar)')
          .setRequired(true)
          .setMinValue(1)
          .setAutocomplete(true),
      )
      .addStringOption((option) =>
        option
          .setName('sebep')
          .setDescription('Katılımcıların göreceği iptal sebebi (en fazla 200 karakter)')
          .setRequired(true)
          .setMinLength(1)
          .setMaxLength(TOURNAMENT_LIMITS.cancelReasonMax),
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
  baslat: [...START_STATUSES],
  iptal: [...CANCELLABLE_STATUSES],
  katilimcilar: ['kayit_acik', 'kayit_kapali', 'devam_ediyor', 'tamamlandi', 'iptal'],
  bilgi: ['kayit_acik', 'kayit_kapali', 'devam_ediyor', 'tamamlandi', 'iptal'],
});

/** Turnuvayı yöneten alt komutlar (açan kişi veya sunucu yöneticisi). */
const MANAGE_SUBCOMMANDS = new Set(['kayit-kapat', 'baslat', 'iptal']);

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
    case 'baslat':
      return baslat(interaction, ctx, interaction.options.getInteger('turnuva', true));
    case 'iptal':
      return iptal(interaction, ctx, {
        tournamentId: interaction.options.getInteger('turnuva', true),
        reason: interaction.options.getString('sebep', true),
      });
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
    const needle = foldForSearch(query.trim());
    tournaments = ctx.repos.participants
      .listTournamentsOfPlayer(interaction.guildId, player.id, [...LEAVE_STATUSES])
      .filter((t) => foldForSearch(t.name).includes(needle));
  } else {
    const statuses = AUTOCOMPLETE_STATUSES[subcommand];
    if (!statuses) return [];
    // Yönetim komutlarında yalnızca kişinin yönetebildikleri (açtıkları; yöneticiye hepsi).
    // Bu yalnızca kolaylıktır: yetki seçimden sonra serviste yeniden kontrol edilir.
    const createdBy =
      MANAGE_SUBCOMMANDS.has(subcommand) && !isGuildAdmin(interaction.member)
        ? (interaction.user?.id ?? '')
        : null;
    tournaments = ctx.repos.tournaments.listForAutocomplete(
      interaction.guildId,
      statuses,
      query,
      createdBy,
    );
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
  'baslat-onayla': (interaction, ctx, rawId) =>
    baslatOnayla(interaction, ctx, parseTournamentId(rawId)),
  'baslat-vazgec': (interaction) => baslatVazgec(interaction),
  'iptal-onayla': (interaction, ctx, token) => iptalOnayla(interaction, ctx, token),
  'iptal-vazgec': (interaction, ctx, token) => iptalVazgec(interaction, ctx, token),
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
 * Kaydı kapatır. Yönetim yetkisi her çağrıda sunucu tarafında kontrol edilir. Onay sorulmaz
 * (docs/komutlar.md); yönetici gizli bir onay mesajı alır, kanaldaki duyuruda Katıl ve Ayrıl
 * devre dışı kalır ve durum 🟡 Kayıt kapalı olur.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {number} tournamentId
 */
async function kayitKapat(interaction, ctx, tournamentId) {
  const actor = actorOf(interaction);
  const { tournament, participantCount } = ctx.tournaments.closeRegistration({
    guildId: interaction.guildId,
    actorId: actor.id,
    isAdmin: actor.isAdmin,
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
 * Başlatma 1. adım: ne olacağını açıklar; ▶️ Başlat (Success) / ↩️ Vazgeç (Secondary), 5 dk geçerli.
 * Butonda yalnızca turnuva kimliği vardır; onayda yetki, durum ve katılımcılar yeniden okunur.
 * Süre, Discord'un verdiği mesaj zamanından ölçülür (butona güvenilmez).
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {number} tournamentId
 */
async function baslat(interaction, ctx, tournamentId) {
  const actor = actorOf(interaction);
  const { tournament, participantCount, rounds, byes } = ctx.tournaments.prepareStart({
    guildId: interaction.guildId,
    actorId: actor.id,
    isAdmin: actor.isAdmin,
    tournamentId,
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`turnuva:baslat-onayla:${tournament.id}`)
      .setStyle(ButtonStyle.Success)
      .setEmoji('▶️')
      .setLabel('Başlat'),
    new ButtonBuilder()
      .setCustomId(`turnuva:baslat-vazgec:${tournament.id}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('↩️')
      .setLabel('Vazgeç'),
  );
  const expiresAt = Math.floor((Date.now() + CONFIRM_TIMEOUT_MS) / 1000);
  await interaction.reply({
    embeds: [
      warningEmbed(
        'Turnuvayı başlatmak istiyor musun?',
        [
          `${EMOJI.tournament} **${escapeMarkdown(tournament.name)}** · ${TOURNAMENT_STATUS_BADGES[tournament.status]} · ${participantCount} katılımcı`,
          '',
          `Seribaşları sunucu ELO'suna göre belirlenir ve **${rounds}** turluk tek eleme ağacı **bir kez** üretilir.`,
          byes > 0
            ? `**${byes}** oyuncu ilk turu bay geçer (en üst seribaşları).`
            : 'Bay yok: herkes ilk turda oynar.',
          tournament.status === 'kayit_acik'
            ? 'Kayıt hâlâ açık; başlatınca **kayıt da kapanır**.'
            : 'Kayıt zaten kapalı.',
          'İlk tur eşleşmeleri kanala duyurulur; durum 🔵 **Devam ediyor** olur.',
          '',
          `**Bu işlem geri alınamaz.** Onay <t:${expiresAt}:R> geçersiz olur.`,
        ].join('\n'),
        { tournamentName: tournament.name },
      ),
    ],
    components: [row],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * Başlatma 2. adım. Yönetim yetkisi YENİDEN kontrol edilir; süresi dolan onay işlem yapmaz.
 * Sonuç onay mesajının yerine yazılır; başarılıysa kanala ilk tur duyurusu gider ve turnuva
 * duyurusu 🔵 rozetle güncellenir.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {number} tournamentId
 */
async function baslatOnayla(interaction, ctx, tournamentId) {
  await interaction.deferUpdate();
  let result;
  try {
    const createdAt = interaction.message?.createdTimestamp ?? 0;
    if (Date.now() - createdAt > CONFIRM_TIMEOUT_MS) {
      throw new UserError('Bu onayın süresi doldu.', '`/turnuva baslat` komutunu tekrar çalıştır.');
    }
    const actor = actorOf(interaction);
    result = ctx.tournaments.start({
      guildId: interaction.guildId,
      actorId: actor.id,
      isAdmin: actor.isAdmin,
      tournamentId,
    });
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    await interaction.editReply({
      embeds: [errorEmbed(error.what, error.next)],
      components: [],
      allowedMentions: NO_MENTIONS,
    });
    return;
  }

  const { tournament, participantCount, rounds, firstRound } = result;
  await interaction.editReply({
    embeds: [
      successEmbed(
        'Turnuva başladı',
        `${EMOJI.tournament} **${escapeMarkdown(tournament.name)}** başladı. İlk tur eşleşmeleri kanala duyuruldu.`,
        { tournamentName: tournament.name },
      ),
    ],
    components: [],
    allowedMentions: NO_MENTIONS,
  });
  await interaction.followUp({
    embeds: [
      tournamentStartedEmbed(tournament, {
        firstRound,
        rounds,
        roundTitle: roundName(1, rounds),
        participantCount,
      }),
    ],
    allowedMentions: NO_MENTIONS,
  });
  await refreshAnnouncement(interaction, tournament, participantCount);
}

/**
 * Başlatmadan vazgeçilir; veritabanında hiçbir şey değişmemiştir.
 * @param {import('discord.js').ButtonInteraction} interaction
 */
async function baslatVazgec(interaction) {
  await interaction.update({
    embeds: [infoEmbed('Başlatma vazgeçildi', 'Turnuva olduğu gibi duruyor.')],
    components: [],
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * İptal 1. adım: ne olacağını açıklar; 🗑️ İptal et (Danger) / ↩️ Vazgeç (Secondary), 5 dk geçerli.
 * Sebep ve turnuva sunucuda bekleyen onayda tutulur; butonda yalnızca rastgele bir anahtar vardır.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {{ tournamentId: number, reason: string }} input
 */
async function iptal(interaction, ctx, { tournamentId, reason }) {
  const actor = actorOf(interaction);
  const pending = ctx.tournaments.prepareCancel({
    guildId: interaction.guildId,
    actorId: actor.id,
    isAdmin: actor.isAdmin,
    tournamentId,
    reason,
  });
  const { tournament } = pending;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`turnuva:iptal-onayla:${pending.token}`)
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🗑️')
      .setLabel('İptal et'),
    new ButtonBuilder()
      .setCustomId(`turnuva:iptal-vazgec:${pending.token}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('↩️')
      .setLabel('Vazgeç'),
  );
  await interaction.reply({
    embeds: [
      warningEmbed(
        'Turnuvayı iptal etmek istiyor musun?',
        [
          `${EMOJI.tournament} **${escapeMarkdown(tournament.name)}** · ${TOURNAMENT_STATUS_BADGES[tournament.status]} · ${pending.participantCount} katılımcı`,
          `**Sebep:** ${escapeMarkdown(pending.reason)}`,
          '',
          'Turnuva 🔴 **İptal** olur: kimse katılamaz, kalan maçlar oynanmaz.',
          'Katılımcı listesi ve oynanmış maçların ELO değişiklikleri **korunur**.',
          'Kanala sebebiyle birlikte iptal duyurusu yapılır.',
          '',
          `**Bu işlem geri alınamaz.** Onay <t:${Math.floor(pending.expiresAt / 1000)}:R> geçersiz olur.`,
        ].join('\n'),
        { tournamentName: tournament.name },
      ),
    ],
    components: [row],
    flags: MessageFlags.Ephemeral,
    allowedMentions: NO_MENTIONS,
  });
}

/**
 * İptal 2. adım. Yönetim yetkisi YENİDEN kontrol edilir (onay beklerken izin alınmış olabilir).
 * Sonuç onay mesajının yerine yazılır ve butonlar kaldırılır; başarılıysa kanala herkese açık
 * iptal duyurusu gider ve turnuva duyurusu güncellenir.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {string | null} token
 */
async function iptalOnayla(interaction, ctx, token) {
  let result;
  try {
    const actor = actorOf(interaction);
    result = ctx.tournaments.confirmCancel({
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

  const { tournament, participantCount, reason } = result;
  await interaction.update({
    embeds: [
      successEmbed(
        'Turnuva iptal edildi',
        `${EMOJI.tournament} **${escapeMarkdown(tournament.name)}** iptal edildi. Kanala duyuru yapıldı.`,
        { tournamentName: tournament.name },
      ),
    ],
    components: [],
    allowedMentions: NO_MENTIONS,
  });
  await interaction.followUp({
    embeds: [tournamentCancelledEmbed(tournament, { reason, actorId: interaction.user.id })],
    allowedMentions: NO_MENTIONS,
  });
  await refreshAnnouncement(interaction, tournament, participantCount);
}

/**
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 * @param {string | null} token
 */
async function iptalVazgec(interaction, ctx, token) {
  ctx.tournaments.discardCancel({ actorId: interaction.user.id, token: token ?? '' });
  await interaction.update({
    embeds: [infoEmbed('İptal vazgeçildi', 'Turnuva olduğu gibi devam ediyor.')],
    components: [],
    allowedMentions: NO_MENTIONS,
  });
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
  // Formu doldurmadan önce söyle: hesap bağlı değilse veya bitmemiş turnuvası varsa.
  const actor = actorOf(interaction);
  ctx.tournaments.assertCanCreate(interaction.guildId, actor.id);
  await interaction.showModal(buildCreateModal());
}

/**
 * Adım 2: form gönderildi. Yetki YENİDEN kontrol edilir (form açıkken rol alınmış olabilir).
 * Duyuru, formun herkese açık yanıtı olarak kanala gider (botun kanala ayrıca yazma izni
 * gerekmez); mesajın yeri canlı güncelleme için saklanır. Turnuvayı açan kişi ayrıca gizli onay alır.
 * @param {import('discord.js').ModalSubmitInteraction} interaction
 * @param {import('../lib/commandLoader.js').CommandContext} ctx
 */
async function olusturGonder(interaction, ctx) {
  actorOf(interaction); // yalnızca sunucuda; hesap ve sınır create() içinde yeniden kontrol edilir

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
