/**
 * Eşleşme duyurusu (Faz 7): kuyruk servisi bir maç kurunca kanala gönderilir.
 * - Kanal: `/ayarlar eslestirme-kanali` ile seçilen; yoksa eşleşenlerden en son kuyruğa girenin
 *   `/eslestir` yazdığı kanal.
 * - Bahsetme yalnızca eşleşen kişiler için açılır (`allowedMentions.users`); @everyone/rol asla.
 * Gönderilemezse maç geçerli kalır (oyuncular `/kuyruk durum` ile görür); yalnızca günlüğe yazılır.
 */
import { lobbyMatchMessage } from './lobbyEmbeds.js';
import { logger as defaultLogger } from './logger.js';
import { matchFoundEmbed, rankedCancelledEmbed } from './rankedEmbeds.js';

/**
 * Duyurunun mesaj içeriği: yalnızca eşleşen kişileri etiketler.
 * @param {import('../db/repositories/rankedMatchRepository.js').RankedMatch} match
 */
export function buildMatchAnnouncement(match) {
  const users = match.players.map((p) => p.discordId);
  return {
    content: users.map((id) => `<@${id}>`).join(' '),
    embeds: [matchFoundEmbed(match)],
    allowedMentions: { parse: [], users },
  };
}

/**
 * @param {object} deps
 * @param {{ channels: { fetch: (id: string) => Promise<any> } }} deps.client discord.js Client
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {import('pino').Logger} [deps.logger]
 * @returns {(event: import('../services/queueService.js').MatchEvent) => Promise<void>}
 */
export function createMatchAnnouncer({ client, repos, logger = defaultLogger }) {
  return async ({ guildId, matchId, players }) => {
    const match = repos.rankedMatches.findById(guildId, matchId);
    if (!match) return;
    const latest = [...players].sort((a, b) => b.joinedAt - a.joinedAt)[0];
    const channelId =
      repos.guildSettings.get(guildId)?.matchmakingChannelId ?? latest?.channelId ?? null;
    if (!channelId) {
      logger.warn({ guildId, matchId }, 'Eşleşme duyurusu için kanal yok');
      return;
    }
    try {
      const channel = await client.channels.fetch(channelId);
      // Başka sunucunun kanalına asla yazılmaz (ayar bozulmuş olsa bile).
      if (!channel || channel.guildId !== guildId || typeof channel.send !== 'function') {
        logger.warn({ guildId, matchId, channelId }, 'Eşleşme kanalı bulunamadı');
        return;
      }
      const message = await channel.send(buildMatchAnnouncement(match));
      repos.rankedMatches.setAnnouncement(guildId, matchId, channelId, message.id);
    } catch (error) {
      logger.warn({ err: error, guildId, matchId, channelId }, 'Eşleşme duyurusu gönderilemedi');
    }
  };
}

/**
 * Zaman aşımıyla iptal edilen maçın duyurusu: eşleşme duyurusunun kanalına (yoksa sessizce
 * yalnızca günlüğe). Yalnızca maçın oyuncuları etiketlenir; başka sunucunun kanalına yazılmaz.
 * @param {object} deps
 * @param {{ channels: { fetch: (id: string) => Promise<any> } }} deps.client
 * @param {import('pino').Logger} [deps.logger]
 * @returns {(match: import('../db/repositories/rankedMatchRepository.js').RankedMatch) => Promise<void>}
 */
export function createCancelAnnouncer({ client, logger = defaultLogger }) {
  return async (match) => {
    const channelId = match.announcementChannelId;
    if (!channelId) return;
    try {
      const channel = await client.channels.fetch(channelId);
      if (!channel || channel.guildId !== match.guildId || typeof channel.send !== 'function')
        return;
      const users = match.players.map((p) => p.discordId);
      await channel.send({
        content: users.map((id) => `<@${id}>`).join(' '),
        embeds: [rankedCancelledEmbed(match)],
        allowedMentions: { parse: [], users },
      });
    } catch (error) {
      logger.warn(
        { err: error, guildId: match.guildId, matchId: match.id },
        'İptal duyurusu gönderilemedi',
      );
    }
  };
}

/** Aynı maç mesajının iki düzenlemesi arasındaki en kısa süre (Discord hız sınırına saygı). */
export const MIN_EDIT_INTERVAL_MS = 2000;

/**
 * Canlı maç mesajı (Faz 8–9): lobi her adımda ilerledikçe eşleşme duyurusunu düzenler.
 * - Aynı maçın düzenlemeleri sırayla yapılır (eski görünüm yenisinin üstüne yazılmaz).
 * - Maç başına en fazla `MIN_EDIT_INTERVAL_MS`'de bir düzenleme; arada gelen görünümlerden
 *   yalnızca **en sonuncusu** gönderilir (ara durumlar atlanır, son durum her zaman yazılır).
 * - Mesaj bir kez çekilir ve saklanır; her düzenlemede yeniden istenmez. Hata olursa unutulur.
 * Mesaj yoksa veya düzenlenemiyorsa yalnızca günlüğe yazılır. discord.js 429'da kendisi bekler.
 * @param {object} deps
 * @param {{ channels: { fetch: (id: string) => Promise<any> } }} deps.client
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {import('pino').Logger} [deps.logger]
 * @param {() => number} [deps.now]
 * @param {(ms: number) => Promise<void>} [deps.sleep]
 * @returns {(guildId: string, matchId: number, view: import('../services/lobbyManager.js').LobbyView) => Promise<void>}
 */
export function createLobbyPublisher({
  client,
  repos,
  logger = defaultLogger,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  /**
   * @typedef {object} Slot
   * @property {{ guildId: string, view: import('../services/lobbyManager.js').LobbyView } | null} pending
   * @property {Promise<void> | null} running
   * @property {number} lastAt Son düzenlemenin zamanı
   * @property {any} message Saklanan Discord mesajı
   */
  /** @type {Map<number, Slot>} */
  const slots = new Map();

  async function edit(slot, guildId, matchId, view) {
    const match = repos.rankedMatches.findById(guildId, matchId);
    if (!match?.announcementChannelId || !match.announcementMessageId) return;
    try {
      if (!slot.message) {
        const channel = await client.channels.fetch(match.announcementChannelId);
        if (!channel || channel.guildId !== guildId || !channel.messages) return;
        slot.message = await channel.messages.fetch(match.announcementMessageId);
      }
      await slot.message.edit(lobbyMatchMessage(match, view));
    } catch (error) {
      slot.message = null;
      logger.warn({ err: error, guildId, matchId }, 'Canlı maç mesajı güncellenemedi');
    }
  }

  async function drain(slot, matchId) {
    while (slot.pending) {
      const wait = slot.lastAt + MIN_EDIT_INTERVAL_MS - now();
      if (wait > 0) await sleep(wait);
      const { guildId, view } = slot.pending;
      slot.pending = null;
      await edit(slot, guildId, matchId, view);
      slot.lastAt = now();
    }
    slot.running = null;
    // Biten maçın kaydı tutulmaz (bellek sızmasın); yeni görünüm gelirse yeniden oluşur.
    if (repos.rankedMatches.findById(slot.guildId, matchId)?.finishedAt) slots.delete(matchId);
  }

  return (guildId, matchId, view) => {
    let slot = slots.get(matchId);
    if (!slot || slot.guildId !== guildId) {
      slot = { guildId, pending: null, running: null, lastAt: -Infinity, message: null };
      slots.set(matchId, slot);
    }
    slot.pending = { guildId, view };
    slot.running ??= drain(slot, matchId);
    return slot.running;
  };
}
