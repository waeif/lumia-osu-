import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { infoEmbed } from '../lib/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('ping')
  .setDescription('Botun gecikme süresini gösterir');

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
export async function execute(interaction) {
  const response = await interaction.reply({
    embeds: [infoEmbed('🏓 Ölçülüyor…')],
    flags: MessageFlags.Ephemeral,
    withResponse: true,
  });

  // Komutun gönderilmesinden yanıtın oluşmasına kadar geçen süre
  const roundTrip = response.resource.message.createdTimestamp - interaction.createdTimestamp;
  // Discord bağlantısının (WebSocket) gecikmesi; bot yeni açıldıysa henüz ölçülmemiş olabilir (-1)
  const wsPing = interaction.client.ws.ping;

  await interaction.editReply({
    embeds: [
      infoEmbed('🏓 Pong!', undefined, {
        fields: [
          { name: 'Yanıt süresi', value: `${roundTrip} ms`, inline: true },
          {
            name: 'Bağlantı gecikmesi',
            value: wsPing >= 0 ? `${wsPing} ms` : 'Henüz ölçülmedi',
            inline: true,
          },
        ],
      }),
    ],
  });
}
