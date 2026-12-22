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

/**
 * Canlı maç mesajı (Faz 8): lobi her adımda ilerledikçe eşleşme duyurusunu düzenler. Aynı maçın
 * düzenlemeleri sırayla yapılır (eski görünüm yenisinin üstüne yazılmasın). Mesaj yoksa veya
 * düzenlenemiyorsa yalnızca günlüğe yazılır.
 * @param {object} deps
 * @param {{ channels: { fetch: (id: string) => Promise<any> } }} deps.client
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {import('pino').Logger} [deps.logger]
 * @returns {(guildId: string, matchId: number, view: import('../services/lobbyManager.js').LobbyView) => Promise<void>}
 */
export function createLobbyPublisher({ client, repos, logger = defaultLogger }) {
  /** @type {Map<number, Promise<void>>} */
  const chains = new Map();
  async function edit(guildId, matchId, view) {
    const match = repos.rankedMatches.findById(guildId, matchId);
    if (!match?.announcementChannelId || !match.announcementMessageId) return;
    try {
      const channel = await client.channels.fetch(match.announcementChannelId);
      if (!channel || channel.guildId !== guildId || !channel.messages) return;
      const message = await channel.messages.fetch(match.announcementMessageId);
      await message.edit(lobbyMatchMessage(match, view));
    } catch (error) {
      logger.warn({ err: error, guildId, matchId }, 'Canlı maç mesajı güncellenemedi');
    }
  }
  return (guildId, matchId, view) => {
    const next = (chains.get(matchId) ?? Promise.resolve()).then(() =>
      edit(guildId, matchId, view),
    );
    chains.set(matchId, next);
    void next.finally(() => {
      if (chains.get(matchId) === next) chains.delete(matchId);
    });
    return next;
  };
}
