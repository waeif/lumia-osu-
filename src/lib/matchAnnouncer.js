/**
 * Eşleşme duyurusu (Faz 7): kuyruk servisi bir maç kurunca kanala gönderilir.
 * - Kanal: `/ayarlar eslestirme-kanali` ile seçilen; yoksa eşleşenlerden en son kuyruğa girenin
 *   `/eslestir` yazdığı kanal.
 * - Bahsetme yalnızca eşleşen kişiler için açılır (`allowedMentions.users`); @everyone/rol asla.
 * Gönderilemezse maç geçerli kalır (oyuncular `/kuyruk durum` ile görür); yalnızca günlüğe yazılır.
 */
import { logger as defaultLogger } from './logger.js';
import { matchFoundEmbed } from './rankedEmbeds.js';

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
