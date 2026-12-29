import { ButtonStyle } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lobbyMatchMessage } from '../../src/lib/lobbyEmbeds.js';
import { MIN_EDIT_INTERVAL_MS, createLobbyPublisher } from '../../src/lib/matchAnnouncer.js';
import { COLORS } from '../../src/lib/constants.js';
import { createTestDb, GUILD_A, GUILD_B } from '../helpers/db.js';
import { linkedPlayer, seedRankedMatch } from '../helpers/fixtures.js';
import { STARTING_ELO } from '../../src/db/repositories/ratingRepository.js';

const view = (overrides = {}) => ({
  phase: 'katilma',
  lobbyId: 777,
  joinedPlayerIds: [],
  pool: null,
  choices: [],
  rolls: { 1: null, 2: null },
  firstPickTeam: null,
  bans: [],
  played: [],
  score: { 1: 0, 2: 0 },
  turn: null,
  currentSlot: null,
  queuePosition: null,
  ...overrides,
});

let t, p1, p2, id, match;
beforeEach(() => {
  t = createTestDb();
  [p1, p2] = [1, 2].map((n) => linkedPlayer(t, n));
  id = seedRankedMatch(t, GUILD_A, '1v1', [[p1.id], [p2.id]]);
  match = t.repos.rankedMatches.findById(GUILD_A, id);
});
afterEach(() => t.close());

describe('lobbyMatchMessage (canlı maç mesajı)', () => {
  it('katılma: iki sütun, kim geldi yazıyla, osu! lobisi Link butonu; bahsetme kapalı', () => {
    const payload = lobbyMatchMessage(match, view({ joinedPlayerIds: [p1.id] }));
    const embed = payload.embeds[0].data;
    expect(embed.title).toBe(`⚔️ Maç #${id} · ⚔️ 1v1`);
    expect(embed.color).toBe(COLORS.osu);
    expect(embed.description).toContain('3 dakika');
    expect(embed.fields.slice(0, 2).map((f) => f.inline)).toEqual([true, true]);
    expect(embed.fields[0].value).toContain('✅ geldi');
    expect(embed.fields[1].value).toContain('⏳ bekleniyor');
    const button = payload.components[0].components[0].data;
    expect(button).toMatchObject({
      style: ButtonStyle.Link,
      url: 'https://osu.ppy.sh/mp/777',
      label: 'osu! lobisi',
    });
    expect(payload.allowedMentions).toEqual({ parse: [] });
  });

  it('oylama seçenekleri, seçilen havuz ve ELO, 🎲 roll sonuçları, ilk seçim', () => {
    let embed = lobbyMatchMessage(
      match,
      view({
        phase: 'havuz_oylama',
        choices: [
          { name: 'Orta', elo: 1000 },
          { name: 'K*o*lay', elo: 800 },
        ],
      }),
    ).embeds[0].data;
    expect(embed.fields[2]).toMatchObject({
      name: '🗂️ Havuz',
      value: '1) Orta [1000]\n2) K\\*o\\*lay [800]',
    });
    embed = lobbyMatchMessage(
      match,
      view({
        phase: 'pick',
        pool: { name: 'Orta', elo: 1000 },
        rolls: { 1: 20, 2: 70 },
        firstPickTeam: 2,
        turn: 1,
        score: { 1: 1, 2: 0 },
        bans: [
          { team: 1, slot: 'HD1' },
          { team: 2, slot: null },
        ],
        played: [{ slot: 'NM1', pickedBy: 2, winnerTeam: 1, totals: { 1: 812_345, 2: 790_111 } }],
      }),
    ).embeds[0].data;
    expect(embed.fields[2].value).toBe('**Orta** · ELO 1000');
    expect(embed.fields[3]).toMatchObject({
      name: '🎲 Roll',
      value: 'oyuncu1: **20**\noyuncu2: **70**',
    });
    expect(embed.description).toBe(
      '🎯 oyuncu1 (1) - oyuncu2 (0) · Seçim sırası **oyuncu1**’da (lobide yalnızca map kodu yazılır, ör. `HD1`, 90 sn).',
    );
    expect(embed.fields[4]).toMatchObject({
      name: '🗺️ Mapler',
      value:
        '🚫 oyuncu1: HD1\n🚫 oyuncu2: atlandı\n`NM1` oyuncu2 seçti · ✅ **oyuncu1** (812.345 – 790.111)',
    });
    expect(embed.description).not.toContain('/mac sonuc');
  });

  it('skorla biten maç: skor satırı, kazanan ve ELO değişimi', () => {
    t.repos.transactions.completeRankedMatch(GUILD_A, {
      matchId: id,
      winnerTeam: 1,
      team1Score: 4,
      team2Score: 2,
      actorId: 'lumia',
      ratingChanges: [
        {
          playerId: p1.id,
          mode: '1v1',
          rankedMatchId: id,
          eloBefore: STARTING_ELO,
          eloAfter: STARTING_ELO + 16,
          reason: 'mac',
          outcome: 'win',
        },
        {
          playerId: p2.id,
          mode: '1v1',
          rankedMatchId: id,
          eloBefore: STARTING_ELO,
          eloAfter: STARTING_ELO - 16,
          reason: 'mac',
          outcome: 'loss',
        },
      ],
    });
    const done = t.repos.rankedMatches.findById(GUILD_A, id);
    const embed = lobbyMatchMessage(done, view({ phase: 'bitti', score: { 1: 4, 2: 2 } })).embeds[0]
      .data;
    expect(embed.description).toBe(
      '🏆 Tamamlandı: **oyuncu1 (4) - oyuncu2 (2)**. Kazanan: **oyuncu1**.',
    );
    expect(embed.fields[0].value).toContain(`+16 → ${STARTING_ELO + 16}`);
    expect(embed.fields[1].value).toContain(`-16 → ${STARTING_ELO - 16}`);
  });

  it('lobisiz iptal: nedeni ve ELO değişmedi yazılır; lobi yoksa buton yok', () => {
    t.repos.transactions.cancelRankedMatch(GUILD_A, {
      matchId: id,
      reason: 'osu! lobisi açılamadı.',
      actorId: 'lumia',
    });
    const done = t.repos.rankedMatches.findById(GUILD_A, id);
    const payload = lobbyMatchMessage(done, view({ phase: 'bitti', lobbyId: null }));
    expect(payload.embeds[0].data.description).toBe(
      '🔴 İptal: osu! lobisi açılamadı. ELO değişmedi.',
    );
    expect(payload.embeds[0].data.description).not.toContain('/mac sonuc');
    expect(payload.components).toEqual([]);
  });

  it('sırada, hükmen ve iptal durumları yazıyla', () => {
    expect(
      lobbyMatchMessage(match, view({ phase: 'sirada', lobbyId: null, queuePosition: 2 })).embeds[0]
        .data.description,
    ).toContain('Sırada (2.)');
    t.repos.transactions.completeRankedMatch(GUILD_A, {
      matchId: id,
      winnerTeam: 2,
      team1Score: 0,
      team2Score: 1,
      actorId: 'lumia',
      resultType: 'hukmen',
      ratingChanges: [
        {
          playerId: p1.id,
          mode: '1v1',
          rankedMatchId: id,
          eloBefore: STARTING_ELO,
          eloAfter: STARTING_ELO - 20,
          reason: 'mac',
          outcome: 'loss',
        },
        {
          playerId: p2.id,
          mode: '1v1',
          rankedMatchId: id,
          eloBefore: STARTING_ELO,
          eloAfter: STARTING_ELO + 20,
          reason: 'mac',
          outcome: 'win',
        },
      ],
    });
    const done = t.repos.rankedMatches.findById(GUILD_A, id);
    const embed = lobbyMatchMessage(done, view({ phase: 'bitti' })).embeds[0].data;
    expect(embed.description).toContain('hükmen');
    expect(embed.description).toContain('oyuncu2');
    expect(embed.color).toBe(COLORS.success);
  });
});

describe('createLobbyPublisher', () => {
  it('düzenlemeler sırayla, en fazla 2 sn’de bir; aradakiler atlanır, son durum yazılır', async () => {
    t.repos.rankedMatches.setAnnouncement(GUILD_A, id, '400000000000000001', '500000000000000001');
    const edits = [];
    const message = {
      edit: vi.fn(async (payload) => {
        edits.push(payload.embeds[0].data.description);
      }),
    };
    const client = {
      channels: {
        fetch: vi.fn(async () => ({ guildId: GUILD_A, messages: { fetch: async () => message } })),
      },
    };
    let clock = 0;
    const waits = [];
    const sleep = async (ms) => {
      waits.push(ms);
      clock += ms;
    };
    const publish = createLobbyPublisher({
      client,
      repos: t.repos,
      logger: { warn: vi.fn() },
      now: () => clock,
      sleep,
    });
    await Promise.all([
      publish(GUILD_A, id, view({ phase: 'olusturuluyor', lobbyId: null })),
      publish(GUILD_A, id, view({ phase: 'katilma' })), // atlanır
      publish(GUILD_A, id, view({ phase: 'havuz_oylama' })),
    ]);
    expect(edits).toHaveLength(2);
    expect(edits[0]).toContain('açılıyor');
    expect(edits[1]).toContain('Havuz oylaması');
    expect(waits).toEqual([MIN_EDIT_INTERVAL_MS]);
    // Mesaj bir kez çekildi, sonra saklandı.
    expect(client.channels.fetch).toHaveBeenCalledTimes(1);
  });

  it('başka sunucunun kanalı düzenlenmez; hata botu çökertmez', async () => {
    t.repos.rankedMatches.setAnnouncement(GUILD_A, id, '400000000000000001', '500000000000000001');
    const message = { edit: vi.fn() };
    const logger = { warn: vi.fn() };
    let client = {
      channels: {
        fetch: async () => ({ guildId: GUILD_B, messages: { fetch: async () => message } }),
      },
    };
    await createLobbyPublisher({ client, repos: t.repos, logger })(GUILD_A, id, view());
    expect(message.edit).not.toHaveBeenCalled();
    client = {
      channels: {
        fetch: async () => {
          throw new Error('Unknown Channel');
        },
      },
    };
    await expect(
      createLobbyPublisher({ client, repos: t.repos, logger })(GUILD_A, id, view()),
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
  });
});
