/**
 * tournament_participants tablosu. Bu tabloda guild_id yoktur; sunucu sınırı her sorguda
 * tournaments tablosuyla birleştirilerek (tournaments.guild_id) uygulanır.
 */
import { normalizePage } from '../pagination.js';
import { STARTING_ELO } from './ratingRepository.js';

/**
 * Katılım denemesinin sonucu:
 * - `eklendi`
 * - `zaten_kayitli`: oyuncu bu turnuvada zaten var
 * - `kontenjan_dolu`
 * - `kayit_kapali`: turnuva kayıt kabul etmiyor
 * - `turnuva_yok`: turnuva bu sunucuda yok
 * @typedef {'eklendi' | 'zaten_kayitli' | 'kontenjan_dolu' | 'kayit_kapali' | 'turnuva_yok'} JoinResult
 */

/**
 * @typedef {object} ParticipantRow
 * @property {number} playerId
 * @property {string} discordId
 * @property {string | null} osuUsername
 * @property {string | null} osuCountryCode
 * @property {number | null} seed
 * @property {number | null} osuRankAtJoin
 * @property {number} elo Bu sunucudaki ELO (kaydı yoksa başlangıç değeri)
 * @property {string} joinedAt
 */

/** Ayrılmaya izin verilen durumlar: turnuva başlamadan önce. */
const LEAVABLE_STATUSES = ['kayit_acik', 'kayit_kapali'];

/**
 * @param {import('better-sqlite3').Database} db
 */
export function createParticipantRepository(db) {
  const selectTournamentForJoin = db.prepare(`
    SELECT t.status, t.max_participants AS maxParticipants,
           (SELECT COUNT(*) FROM tournament_participants p WHERE p.tournament_id = t.id) AS count,
           EXISTS (SELECT 1 FROM tournament_participants p
                    WHERE p.tournament_id = t.id AND p.player_id = @playerId) AS alreadyJoined
      FROM tournaments t
     WHERE t.guild_id = @guildId AND t.id = @tournamentId`);
  const insert = db.prepare(`
    INSERT INTO tournament_participants (tournament_id, player_id, osu_rank_at_join, joined_at)
    VALUES (@tournamentId, @playerId, @osuRankAtJoin, @now)`);
  const deleteParticipant = db.prepare(`
    DELETE FROM tournament_participants
     WHERE tournament_id = @tournamentId AND player_id = @playerId
       AND tournament_id IN (
         SELECT id FROM tournaments
          WHERE id = @tournamentId AND guild_id = @guildId
            AND status IN (SELECT value FROM json_each(@leavable)))`);
  const selectCount = db.prepare(`
    SELECT COUNT(*) AS n
      FROM tournament_participants p
      JOIN tournaments t ON t.id = p.tournament_id
     WHERE t.guild_id = ? AND p.tournament_id = ?`);
  const selectIsParticipant = db.prepare(`
    SELECT 1
      FROM tournament_participants p
      JOIN tournaments t ON t.id = p.tournament_id
     WHERE t.guild_id = ? AND p.tournament_id = ? AND p.player_id = ?`);
  // Sıra: seribaşı (turnuva başladıysa) → bu sunucudaki ELO (yüksekten düşüğe; ELO kaydı yoksa
  // başlangıç değeri) → katılırken alınan osu! rank'ı → katılma zamanı. Tek JOIN'li sorgu (N+1 yok).
  const selectPage = db.prepare(`
    SELECT p.player_id        AS playerId,
           pl.discord_id      AS discordId,
           pl.osu_username    AS osuUsername,
           pl.osu_country_code AS osuCountryCode,
           p.seed,
           p.osu_rank_at_join AS osuRankAtJoin,
           COALESCE(r.elo, ${STARTING_ELO}) AS elo,
           p.joined_at        AS joinedAt
      FROM tournament_participants p
      JOIN tournaments t ON t.id = p.tournament_id
      JOIN players pl ON pl.id = p.player_id
      LEFT JOIN player_ratings r ON r.guild_id = t.guild_id AND r.mode = '1v1' AND r.player_id = p.player_id
     WHERE t.guild_id = @guildId AND p.tournament_id = @tournamentId
     ORDER BY p.seed ASC NULLS LAST, elo DESC, p.osu_rank_at_join ASC NULLS LAST,
              p.joined_at ASC, p.player_id ASC
     LIMIT @limit OFFSET @offset`);
  const selectForSeeding = db.prepare(`
    SELECT p.player_id        AS playerId,
           pl.osu_rank        AS osuRank,
           p.osu_rank_at_join AS osuRankAtJoin,
           COALESCE(r.elo, ${STARTING_ELO}) AS elo,
           p.joined_at        AS joinedAt
      FROM tournament_participants p
      JOIN tournaments t ON t.id = p.tournament_id
      JOIN players pl ON pl.id = p.player_id
      LEFT JOIN player_ratings r ON r.guild_id = t.guild_id AND r.mode = '1v1' AND r.player_id = p.player_id
     WHERE t.guild_id = ? AND p.tournament_id = ?
     ORDER BY p.joined_at ASC, p.player_id ASC`);
  const selectTournamentsOfPlayer = db.prepare(`
    SELECT t.id, t.name, t.status
      FROM tournament_participants p
      JOIN tournaments t ON t.id = p.tournament_id
     WHERE t.guild_id = @guildId AND p.player_id = @playerId
       AND t.status IN (SELECT value FROM json_each(@statuses))
     ORDER BY t.created_at DESC, t.id DESC
     LIMIT 25`);

  const selectUnstartedOfPlayer = db.prepare(`
    SELECT t.guild_id AS guildId, t.id AS tournamentId
      FROM tournament_participants p
      JOIN tournaments t ON t.id = p.tournament_id
     WHERE p.player_id = @playerId
       AND t.status IN (SELECT value FROM json_each(@leavable))
     ORDER BY t.id`);

  const selectOngoingCountOfPlayer = db.prepare(`
    SELECT COUNT(*) AS count
      FROM tournament_participants p
      JOIN tournaments t ON t.id = p.tournament_id
     WHERE p.player_id = ? AND t.status = 'devam_ediyor'`);

  // Kontrol ve ekleme tek transaction'da: arada başka bir katılım araya giremez,
  // kontenjan aşılamaz.
  const join = db.transaction(
    /** @returns {JoinResult} */
    ({ guildId, tournamentId, playerId, osuRankAtJoin, now }) => {
      const t = selectTournamentForJoin.get({ guildId, tournamentId, playerId });
      if (!t) return 'turnuva_yok';
      if (t.alreadyJoined) return 'zaten_kayitli';
      if (t.status !== 'kayit_acik') return 'kayit_kapali';
      if (t.count >= t.maxParticipants) return 'kontenjan_dolu';
      insert.run({ tournamentId, playerId, osuRankAtJoin, now });
      return 'eklendi';
    },
  );

  return {
    /**
     * Oyuncuyu turnuvaya ekler; turnuvanın sunucusu, durumu ve kontenjanı aynı anda kontrol edilir.
     * @param {string} guildId
     * @param {number} tournamentId
     * @param {number} playerId
     * @param {number | null} osuRankAtJoin Katılım anındaki osu! rank'ı
     * @param {string} [now]
     * @returns {JoinResult}
     */
    add(guildId, tournamentId, playerId, osuRankAtJoin, now = new Date().toISOString()) {
      return join({ guildId, tournamentId, playerId, osuRankAtJoin, now });
    },

    /**
     * Oyuncuyu turnuvadan çıkarır; yalnızca turnuvanın durumu `statuses` içindeyse.
     * Durum kontrolü ve silme tek SQL ifadesindedir: arada durum değişirse silinmez.
     * @param {string} guildId
     * @param {number} tournamentId
     * @param {number} playerId
     * @param {import('./tournamentRepository.js').TournamentStatus[]} [statuses]
     *   Varsayılan: başlamamış turnuvalar (`kayit_acik`, `kayit_kapali`). Oyuncunun kendi
     *   isteğiyle ayrılması `['kayit_acik']` ile çağrılır.
     * @returns {boolean} false: kayıtlı değil, durum uygun değil veya turnuva bu sunucuda yok
     */
    remove(guildId, tournamentId, playerId, statuses = LEAVABLE_STATUSES) {
      return (
        deleteParticipant.run({
          guildId,
          tournamentId,
          playerId,
          leavable: JSON.stringify(statuses),
        }).changes === 1
      );
    },

    /**
     * @param {string} guildId
     * @param {number} tournamentId
     * @returns {number}
     */
    count(guildId, tournamentId) {
      return selectCount.get(guildId, tournamentId).n;
    },

    /**
     * @param {string} guildId
     * @param {number} tournamentId
     * @param {number} playerId
     * @returns {boolean}
     */
    isParticipant(guildId, tournamentId, playerId) {
      return selectIsParticipant.get(guildId, tournamentId, playerId) !== undefined;
    },

    /**
     * `/turnuva katilimcilar`: oyuncu bilgileri ve sunucu ELO'suyla tek sorguda, sayfalı.
     * @param {string} guildId
     * @param {number} tournamentId
     * @param {import('../pagination.js').PageOptions} [options]
     * @returns {import('../pagination.js').Page<ParticipantRow>}
     */
    listPage(guildId, tournamentId, options) {
      const { page, pageSize, limit, offset } = normalizePage(options);
      const items = selectPage.all({ guildId, tournamentId, limit, offset });
      return { items, total: selectCount.get(guildId, tournamentId).n, page, pageSize };
    },

    /**
     * Turnuva başlarken seribaşı hesaplamak için tüm katılımcılar (bu sunucudaki ELO ve güncel
     * osu! rank'ı ile).
     * @param {string} guildId
     * @param {number} tournamentId
     * @returns {{ playerId: number, osuRank: number | null, osuRankAtJoin: number | null, elo: number, joinedAt: string }[]}
     */
    listForSeeding(guildId, tournamentId) {
      return selectForSeeding.all(guildId, tournamentId);
    },

    /**
     * Oyuncunun bu sunucuda kayıtlı olduğu turnuvalar (ör. `/turnuva ayril` otomatik tamamlaması).
     * @param {string} guildId
     * @param {number} playerId
     * @param {import('./tournamentRepository.js').TournamentStatus[]} statuses
     * @returns {{ id: number, name: string, status: string }[]}
     */
    listTournamentsOfPlayer(guildId, playerId, statuses) {
      return selectTournamentsOfPlayer.all({
        guildId,
        playerId,
        statuses: JSON.stringify(statuses),
      });
    },

    /**
     * Oyuncunun TÜM sunuculardaki devam eden turnuva sayısı (osu! hesabı sunucudan bağımsız
     * olduğu için hesap kaldırma kontrolünde kullanılır). Yalnızca sayı döner: başka sunucunun
     * turnuva bilgisi (ad, kimlik) dışarı çıkmaz.
     * @param {number} playerId
     * @returns {number}
     */
    countOngoingTournamentsOfPlayer(playerId) {
      return selectOngoingCountOfPlayer.get(playerId).count;
    },

    /**
     * Oyuncunun TÜM sunuculardaki başlamamış (`kayit_acik`, `kayit_kapali`) turnuva kayıtları.
     * Yalnızca hesap kaldırma işleminde, kayıtları silmek ve duyuruları güncellemek için kullanılır;
     * sonuç kullanıcıya başka sunucunun bilgisi olarak gösterilmez.
     * @param {number} playerId
     * @returns {{ guildId: string, tournamentId: number }[]}
     */
    listUnstartedOfPlayer(playerId) {
      return selectUnstartedOfPlayer.all({ playerId, leavable: JSON.stringify(LEAVABLE_STATUSES) });
    },
  };
}
