import { MessageFlags } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { data, execute } from '../../src/commands/ping.js';

describe('/ping', () => {
  it('Türkçe açıklaması var', () => {
    expect(data.toJSON()).toMatchObject({
      name: 'ping',
      description: 'Botun gecikme süresini gösterir',
    });
  });

  it('yanıt süresini ve bağlantı gecikmesini gösterir', async () => {
    const interaction = {
      createdTimestamp: 1000,
      client: { ws: { ping: 42 } },
      reply: vi.fn().mockResolvedValue({ resource: { message: { createdTimestamp: 1150 } } }),
      editReply: vi.fn().mockResolvedValue(undefined),
    };

    await execute(interaction);

    expect(interaction.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral);
    const fields = interaction.editReply.mock.calls[0][0].embeds[0].data.fields;
    expect(fields.map((f) => f.value)).toEqual(['150 ms', '42 ms']);
  });

  it('bağlantı gecikmesi henüz ölçülmediyse bunu yazar', async () => {
    const interaction = {
      createdTimestamp: 1000,
      client: { ws: { ping: -1 } },
      reply: vi.fn().mockResolvedValue({ resource: { message: { createdTimestamp: 1010 } } }),
      editReply: vi.fn().mockResolvedValue(undefined),
    };
    await execute(interaction);
    const fields = interaction.editReply.mock.calls[0][0].embeds[0].data.fields;
    expect(fields[1].value).toBe('Henüz ölçülmedi');
  });
});
