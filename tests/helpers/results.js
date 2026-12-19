/**
 * Sonuç testleri için: gerçek servislerle başlatılmış bir turnuva (ağaç `/turnuva baslat` ile
 * aynı yoldan üretilir). Oyuncuların osu! rank'ı sırayla 1000, 2000, … olduğu için seribaşları
 * oyuncu sırasıyla aynıdır: 4 kişide 1. tur (o1–o4) ve (o2–o3).
 */
import { vi } from 'vitest';
import { createTournamentService } from '../../src/services/tournamentService.js';

export const CREATOR = '300000000000000001';

/** n. oyuncunun Discord kimliği. */
export const discordOf = (n) => `4000000000000000${String(n).padStart(2, '0')}`;

/**
 * @param {{ repos: import('../../src/db/index.js').Repositories }} t
 * @param {string} guildId
 * @param {{ players?: number, bestOf?: string, now?: () => number }} [options]
 */
export function startedTournament(t, guildId, { players = 4, bestOf = 'BO3', now } = {}) {
  const service = createTournamentService({
    repos: t.repos,
    osuApi: { getUser: vi.fn() },
    ...(now && { now }),
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
  });
  const creator = t.repos.players.getOrCreate(CREATOR);
  if (!t.repos.players.findById(creator.id).osuUserId) {
    t.repos.players.linkOsuAccount(creator.id, {
      osuUserId: 777001,
      username: 'kurucu',
      countryCode: 'TR',
      rank: 1,
      pp: 1,
      avatarUrl: null,
    });
  }
  const tournament = service.create({
    guildId,
    actorId: CREATOR,
    form: { name: 'Kış Kupası', description: '', maxParticipants: '64', bestOf, rankRange: '' },
  });
  const ids = [];
  for (let n = 1; n <= players; n++) {
    const p = t.repos.players.getOrCreate(discordOf(n));
    t.repos.players.linkOsuAccount(p.id, {
      osuUserId: 9000 + n,
      username: `o${n}`,
      countryCode: 'TR',
      rank: 1000 * n,
      pp: null,
      avatarUrl: `https://a.ppy.sh/${9000 + n}`,
    });
    t.repos.participants.add(guildId, tournament.id, p.id, 1000 * n);
    ids.push(p.id);
  }
  service.start({ guildId, actorId: CREATOR, tournamentId: tournament.id });
  const matches = t.repos.matches.listByTournament(guildId, tournament.id);
  /** @param {number} round @param {number} position */
  const matchAt = (round, position) =>
    matches.find((m) => m.round === round && m.position === position).id;
  return { tournamentId: tournament.id, playerIds: ids, matchAt };
}
