/**
 * Turnuva maç sonuçları: eşleşme listesi, sonuç bildirme, rakip onayı / itirazı ve turnuva
 * yöneticisinin düzeltmesi. Discord'dan bağımsızdır; kimin ne yapabileceği burada, maç ve turnuva
 * veritabanından okunduktan sonra SUNUCU TARAFINDA kontrol edilir (buton kimliğine güvenilmez).
 *
 * Roller (maç başına):
 * - **oyuncu**: maçın iki oyuncusundan biri. Bildirir; rakibin bildirimini onaylar / itiraz eder.
 * - **yönetici**: turnuvayı açan kişi veya "Sunucuyu Yönet" izni olan, maçta OYNAMAYAN kişi.
 *   Bildirimi doğrudan kesinleşir; itirazı çözer; sonucu düzeltir. Kendi maçında yönetici yetkisi
 *   kullanılamaz (çıkar çatışması): orada oyuncu gibi davranır.
 *
 * Skor her zaman maçtaki sırayla yazılır: "1. oyuncu-2. oyuncu" (ör. `3-1`); kazanan skordan anlaşılır.
 * Sonucun kaydı ve kazananın sonraki maça geçmesi tek transaction'dır (`transactions.confirmMatchResult`).
 */
import { randomBytes } from 'node:crypto';
import { CONFIRM_TIMEOUT_MS, MATCH_STATUS_LABELS } from '../lib/constants.js';
import { UserError } from '../lib/errors.js';
import { isTournamentManager } from '../lib/permissions.js';
import { foldForSearch } from '../lib/searchText.js';
import { roundName } from './bracket.js';

/** @typedef {import('../db/repositories/matchRepository.js').MatchDetail} MatchDetail */
/** @typedef {import('../db/repositories/tournamentRepository.js').Tournament} Tournament */

/** Düzeltme sebebi sınırı (iptal sebebiyle aynı). */
export const REASON_MAX = 200;

/** Bildirilebilen (henüz kesinleşmemiş) maç durumları. */
const OPEN_STATUSES = Object.freeze(['bekliyor', 'bildirildi', 'itiraz']);
/** Kesinleşmiş maç durumları. */
const FINAL_STATUSES = Object.freeze(['onaylandi', 'duzeltildi']);

/**
 * "3-1", "3 - 1", "3:1" → [3, 1]. Skor maçtaki sırayladır (1. oyuncu-2. oyuncu).
 * @param {string} raw
 * @returns {[number, number]}
 * @throws {UserError}
 */
export function parseScore(raw) {
  const match = /^\s*(\d{1,2})\s*[-–:]\s*(\d{1,2})\s*$/.exec(raw ?? '');
  if (!match) {
    throw new UserError(
      '**skor** "1. oyuncu-2. oyuncu" biçiminde iki sayı olmalı.',
      'Skoru maç listesindeki sırayla yaz (ör. `3-1`).',
    );
  }
  return [Number(match[1]), Number(match[2])];
}

/**
 * BO*n* kuralı: kazanan ⌈n/2⌉ alır, kaybeden 0 … ⌈n/2⌉−1.
 * @param {number} bestOf
 * @param {number} a 1. oyuncunun skoru
 * @param {number} b 2. oyuncunun skoru
 * @throws {UserError}
 */
export function assertScoreFitsBestOf(bestOf, a, b) {
  const need = Math.ceil(bestOf / 2);
  if (Math.max(a, b) !== need || Math.min(a, b) >= need) {
    const loserRange = need === 1 ? '0' : `0–${need - 1}`;
    throw new UserError(
      `Bu maç BO${bestOf}: kazanan skoru ${need}, kaybeden skoru ${loserRange} olmalı.`,
      `Skoru maç listesindeki sırayla yaz (ör. \`${need}-${need - 1}\`).`,
    );
  }
}

/**
 * Skoru maça uygular: kazananı ve kazanan/kaybeden skorlarını bulur.
 * @param {Pick<MatchDetail, 'bestOf' | 'player1Id' | 'player2Id'>} match
 * @param {string} rawScore
 * @returns {{ winnerId: number, loserId: number, player1Score: number, player2Score: number, winnerScore: number, loserScore: number }}
 * @throws {UserError}
 */
export function resultFromScore(match, rawScore) {
  const [player1Score, player2Score] = parseScore(rawScore);
  assertScoreFitsBestOf(match.bestOf, player1Score, player2Score);
  const p1Won = player1Score > player2Score;
  return {
    winnerId: p1Won ? match.player1Id : match.player2Id,
    loserId: p1Won ? match.player2Id : match.player1Id,
    player1Score,
    player2Score,
    winnerScore: Math.max(player1Score, player2Score),
    loserScore: Math.min(player1Score, player2Score),
  };
}

/**
 * Sebep: boş olamaz, en fazla 200 karakter, görünmeyen karakter yok.
 * @param {string} raw
 * @returns {string}
 * @throws {UserError}
 */
export function validateReason(raw) {
  const reason = (raw ?? '').trim().replace(/\s{2,}/g, ' ');
  if (reason.length === 0) {
    throw new UserError('**sebep** boş olamaz.', 'Oyuncuların göreceği kısa bir sebep yaz.');
  }
  if (reason.length > REASON_MAX) {
    throw new UserError(`**sebep** en fazla ${REASON_MAX} karakter olabilir.`, 'Sebebi kısalt.');
  }
  if (/[\p{Cc}\p{Cf}]/u.test(reason)) {
    throw new UserError(
      '**sebep** görünmeyen veya özel karakter içeriyor.',
      'Sebebi elle yeniden yaz.',
    );
  }
  return reason;
}

/**
 * Şu an oynanan tur: kesinleşmemiş maçı olan ilk tur; hepsi bittiyse son tur.
 * @param {Pick<MatchDetail, 'round' | 'status'>[]} matches
 * @returns {number}
 */
export function currentRound(matches) {
  const open = matches.filter((m) => OPEN_STATUSES.includes(m.status)).map((m) => m.round);
  if (open.length > 0) return Math.min(...open);
  return matches.length === 0 ? 1 : Math.max(...matches.map((m) => m.round));
}

/**
 * Maçın okunur adı: "Yarı Final · Maç 1".
 * @param {Pick<MatchDetail, 'round' | 'position'>} match
 * @param {number} rounds
 */
export function matchLabel(match, rounds) {
  return `${roundName(match.round, rounds)} · Maç ${match.position}`;
}

const NOT_FOUND = () =>
  new UserError('Bu maç bulunamadı.', 'Maçı listeden seç; maçları `/eslesmeler` ile görebilirsin.');
const TOURNAMENT_NOT_RUNNING = () =>
  new UserError(
    'Bu maçın turnuvası devam etmiyor (bitti veya iptal edildi).',
    'Turnuvanın durumunu `/turnuva bilgi` ile görebilirsin.',
  );
const PLAYERS_UNKNOWN = () =>
  new UserError(
    'Bu maçın oyuncuları henüz belli değil.',
    'Önceki tur maçlarının sonuçlanmasını bekle; durumu `/eslesmeler` ile görebilirsin.',
  );
const REPORT_GONE = () =>
  new UserError(
    'Bu bildirim artık geçerli değil (sonuç kesinleşti veya değişti).',
    'Maçın güncel durumunu `/eslesmeler` ile görebilirsin.',
  );
const OWN_MATCH_AS_MANAGER = () =>
  new UserError(
    'Kendi oynadığın maçın sonucunu yönetici olarak değiştiremezsin.',
    'Maçta oynamayan bir sunucu yöneticisinden (Sunucuyu Yönet) düzeltmesini iste.',
  );
const DISPUTED = (tournament) =>
  new UserError(
    'Bu maçın sonucu tartışmalı; turnuvayı yöneten kişi karar verecek.',
    `Turnuvayı açan kişiye (<@${tournament.createdBy}>) veya bir sunucu yöneticisine yaz.`,
  );

/**
 * İşlem sonrası kanala yazılacak güncel durum.
 * @typedef {object} ResultOutcome
 * @property {MatchDetail} match Kesinleşen maç (güncel)
 * @property {Tournament} tournament
 * @property {number} rounds
 * @property {boolean} tournamentFinished Bu işlemle turnuva tamamlandı mı
 * @property {MatchDetail | null} nextMatch Kazananın sonraki maçı (final ise null)
 * @property {import('../db/repositories/playerRepository.js').Player | null} champion Turnuva tamamlandıysa şampiyon
 * @property {{ winnerId: number | null, player1Score: number | null, player2Score: number | null }} [previous] Düzeltmede eski sonuç
 * @property {string} [reason] Düzeltme sebebi
 */

/**
 * @param {object} deps
 * @param {import('../db/index.js').Repositories} deps.repos
 * @param {() => number} [deps.now]
 * @param {() => string} [deps.randomToken]
 */
export function createMatchResultService({
  repos,
  now = Date.now,
  randomToken = () => randomBytes(8).toString('hex'),
}) {
  /**
   * Onay bekleyen düzeltmeler (bellekte, 5 dk, tek kullanımlık). Butonda yalnızca anahtar vardır.
   * @type {Map<string, { guildId: string, actorId: string, matchId: number, result: ReturnType<typeof resultFromScore>, reason: string, before: { status: string, winnerId: number | null, player1Score: number | null, player2Score: number | null }, expiresAt: number }>}
   */
  const pendingCorrections = new Map();
  const purgeExpired = () => {
    for (const [token, pending] of pendingCorrections) {
      if (pending.expiresAt <= now()) pendingCorrections.delete(token);
    }
  };
  const isoNow = () => new Date(now()).toISOString();

  /**
   * Maç ve turnuvası; başka sunucunun maçı bulunmaz.
   * @param {string} guildId
   * @param {number} matchId
   * @returns {{ match: MatchDetail, tournament: Tournament }}
   */
  function load(guildId, matchId) {
    const match = Number.isInteger(matchId) ? repos.matches.findById(guildId, matchId) : undefined;
    if (!match) throw NOT_FOUND();
    const tournament = repos.tournaments.findById(guildId, match.tournamentId);
    if (!tournament) throw NOT_FOUND();
    return { match, tournament };
  }

  /**
   * Kişinin bu maçtaki rolü.
   * @param {MatchDetail} match
   * @param {Tournament} tournament
   * @param {string} actorId
   * @param {boolean | undefined} isAdmin
   * @returns {'oyuncu' | 'yonetici' | null}
   */
  function roleOf(match, tournament, actorId, isAdmin) {
    if (actorId === match.player1DiscordId || actorId === match.player2DiscordId) return 'oyuncu';
    return isTournamentManager(tournament, { id: actorId, isAdmin: isAdmin === true })
      ? 'yonetici'
      : null;
  }

  /** @param {MatchDetail} match */
  const roundsOf = (match) =>
    Math.max(
      ...repos.matches.listByTournament(match.guildId, match.tournamentId).map((m) => m.round),
    );

  /**
   * Sonucu kesinleştirir (onay, yönetici bildirimi veya düzeltme) ve güncel durumu döner.
   * @param {string} guildId
   * @param {MatchDetail} match
   * @param {{ result: ReturnType<typeof resultFromScore>, status: 'onaylandi' | 'duzeltildi', actorId: string, reportId?: number | null, reason?: string | null }} input
   * @returns {ResultOutcome}
   */
  function finalize(guildId, match, { result, status, actorId, reportId = null, reason = null }) {
    const tx = repos.transactions.confirmMatchResult(guildId, {
      matchId: match.id,
      winnerId: result.winnerId,
      player1Score: result.player1Score,
      player2Score: result.player2Score,
      status,
      actorId,
      reportId,
      reason,
      now: isoNow(),
    });
    if (!tx.ok) {
      switch (tx.reason) {
        case 'sonraki_mac_basladi':
          throw new UserError(
            'Kazananın sonraki maçı bildirildi veya oynandı; bu sonuç artık düzeltilemez.',
            'Önce sonraki tur maçını düzeltmelisin.',
          );
        case 'turnuva_devam_etmiyor':
          throw TOURNAMENT_NOT_RUNNING();
        case 'oyuncular_belli_degil':
          throw PLAYERS_UNKNOWN();
        default:
          // Maç bu arada başka biri tarafından sonuçlandırıldı.
          throw REPORT_GONE();
      }
    }
    const fresh = repos.matches.findById(guildId, match.id);
    const tournament = repos.tournaments.findById(guildId, match.tournamentId);
    const champion =
      tournament.status === 'tamamlandi' && match.nextMatchId === null
        ? (repos.players.findById(tournament.championPlayerId) ?? null)
        : null;
    return {
      match: fresh,
      tournament,
      rounds: roundsOf(match),
      tournamentFinished: tx.tournamentFinished === true,
      nextMatch:
        match.nextMatchId === null ? null : repos.matches.findById(guildId, match.nextMatchId),
      champion,
    };
  }

  /**
   * Bildirim/onay için ortak ön koşullar: turnuva sürüyor, iki oyuncu belli, maç kesinleşmemiş.
   * @param {MatchDetail} match
   * @param {Tournament} tournament
   * @param {'oyuncu' | 'yonetici'} role
   */
  function assertReportable(match, tournament, role) {
    if (match.status === 'bay') {
      throw new UserError(
        'Bu maç bay geçişi; sonucu bildirilmez.',
        'Sıradaki maçı `/eslesmeler` ile görebilirsin.',
      );
    }
    if (FINAL_STATUSES.includes(match.status)) {
      throw new UserError(
        'Bu maçın sonucu zaten kesinleşti.',
        role === 'yonetici'
          ? 'Yanlışsa `/sonuc duzelt` ile düzelt.'
          : `Sonuç yanlışsa turnuvayı açan kişiye (<@${tournament.createdBy}>) haber ver.`,
      );
    }
    if (tournament.status !== 'devam_ediyor') throw TOURNAMENT_NOT_RUNNING();
    if (match.player1Id === null || match.player2Id === null) throw PLAYERS_UNKNOWN();
  }

  return {
    /**
     * `/eslesmeler`: turnuvanın tüm maçları (tur ve sıra düzeninde) ve izleyenin oyuncu kimliği.
     * @param {{ guildId: string, tournamentId: number | null, viewerId: string }} input
     *   tournamentId null ise sunucuda tek devam eden turnuva seçilir.
     * @returns {{ tournament: Tournament, matches: MatchDetail[], rounds: number, current: number, viewerPlayerId: number | null }}
     * @throws {UserError}
     */
    getBracket({ guildId, tournamentId, viewerId }) {
      let id = tournamentId;
      if (id === null) {
        const running = repos.tournaments.listForAutocomplete(guildId, ['devam_ediyor']);
        if (running.length !== 1) {
          throw new UserError(
            running.length === 0
              ? 'Şu an devam eden bir turnuva yok.'
              : 'Sunucuda birden fazla devam eden turnuva var.',
            '**turnuva** seçeneğinden görmek istediğin turnuvayı seç.',
          );
        }
        id = running[0].id;
      }
      const tournament = repos.tournaments.findById(guildId, id);
      if (!tournament) {
        throw new UserError('Bu turnuva bulunamadı.', 'Turnuvayı `/eslesmeler` listesinden seç.');
      }
      const matches = repos.matches.listByTournament(guildId, id);
      if (matches.length === 0) {
        throw new UserError(
          'Bu turnuvanın henüz eşleşmesi yok (turnuva başlamadı).',
          'Eşleşmeler turnuva `/turnuva baslat` ile başlatılınca oluşur.',
        );
      }
      return {
        tournament,
        matches,
        rounds: Math.max(...matches.map((m) => m.round)),
        current: currentRound(matches),
        viewerPlayerId: repos.players.findByDiscordId(viewerId)?.id ?? null,
      };
    },

    /**
     * `/sonuc bildir`.
     * - Yönetici (maçta oynamıyor): sonuç doğrudan kesinleşir → `{ kind: 'kesinlesti' }`.
     * - Oyuncu, maç `bekliyor`: bildirim kaydedilir, rakibin onayı beklenir → `{ kind: 'bildirildi' }`.
     * - Rakip zaten bildirmiş: aynı sonuçsa onay sayılır (`kesinlesti`); farklıysa itiraz olur
     *   (`{ kind: 'itiraz' }`) ve turnuva yöneticisi karar verir.
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, matchId: number, score: string }} input
     * @throws {UserError}
     */
    report({ guildId, actorId, isAdmin, matchId, score }) {
      const { match, tournament } = load(guildId, matchId);
      const role = roleOf(match, tournament, actorId, isAdmin);
      if (role === null) {
        throw new UserError(
          'Bu maçın sonucunu yalnızca maçın iki oyuncusu ve turnuvayı yöneten kişi bildirebilir.',
          'Kendi maçlarını `/eslesmeler` ile görebilirsin.',
        );
      }
      assertReportable(match, tournament, role);
      const result = resultFromScore(match, score);

      if (role === 'yonetici') {
        return {
          kind: 'kesinlesti',
          ...finalize(guildId, match, { result, status: 'onaylandi', actorId }),
        };
      }
      if (match.status === 'itiraz') throw DISPUTED(tournament);

      if (match.status === 'bekliyor') {
        const tx = repos.transactions.reportMatchResult(guildId, {
          matchId: match.id,
          reporterDiscordId: actorId,
          winnerId: result.winnerId,
          winnerScore: result.winnerScore,
          loserScore: result.loserScore,
          now: isoNow(),
        });
        if (!tx.ok) {
          // Ör. rakip aynı anda bildirdi: kullanıcı yeniden denediğinde doğru yola girer.
          throw new UserError(
            'Bu maçın durumu az önce değişti.',
            'Komutu tekrar çalıştır veya maçı `/eslesmeler` ile kontrol et.',
          );
        }
        return {
          kind: 'bildirildi',
          match: repos.matches.findById(guildId, match.id),
          tournament,
          rounds: roundsOf(match),
          reportId: tx.reportId,
          opponentDiscordId:
            actorId === match.player1DiscordId ? match.player2DiscordId : match.player1DiscordId,
        };
      }

      // match.status === 'bildirildi'
      const pending = repos.matchReports.findPendingByMatch(guildId, match.id);
      if (!pending) throw REPORT_GONE();
      if (pending.reporterDiscordId === actorId) {
        throw new UserError(
          'Bu maçın sonucunu zaten bildirdin.',
          'Rakibinin bildirim mesajındaki ✅ Onayla butonuna basmasını bekle.',
        );
      }
      const same =
        pending.winnerId === result.winnerId &&
        pending.winnerScore === result.winnerScore &&
        pending.loserScore === result.loserScore;
      if (same) {
        return {
          kind: 'kesinlesti',
          ...finalize(guildId, match, {
            result,
            status: 'onaylandi',
            actorId,
            reportId: pending.id,
          }),
        };
      }
      const tx = repos.transactions.disputeMatchResult(guildId, {
        matchId: match.id,
        reportId: pending.id,
        actorId,
        counter: {
          reporterDiscordId: actorId,
          winnerId: result.winnerId,
          winnerScore: result.winnerScore,
          loserScore: result.loserScore,
        },
        now: isoNow(),
      });
      if (!tx.ok) throw REPORT_GONE();
      return {
        kind: 'itiraz',
        match: repos.matches.findById(guildId, match.id),
        tournament,
        rounds: roundsOf(match),
        reportId: pending.id,
      };
    },

    /**
     * Bildirim mesajındaki ✅ Onayla / ⚠️ İtiraz et. Basan kişi, maç ve bildirim her basışta
     * yeniden kontrol edilir.
     * - Onayla: bildirmeyen rakip (bildirim beklemedeyken) veya yönetici (itirazlıyken de).
     * - İtiraz et: yalnızca bildirmeyen rakip.
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, reportId: number, action: 'onayla' | 'itiraz' }} input
     * @returns {({ kind: 'kesinlesti' } & ResultOutcome) | { kind: 'itiraz', match: MatchDetail, tournament: Tournament, rounds: number, reportId: number }}
     * @throws {UserError}
     */
    respond({ guildId, actorId, isAdmin, reportId, action }) {
      const report = repos.matchReports.findById(guildId, reportId);
      if (!report) throw REPORT_GONE();
      const { match, tournament } = load(guildId, report.matchId);
      if (
        !['beklemede', 'itiraz'].includes(report.status) ||
        !['bildirildi', 'itiraz'].includes(match.status)
      ) {
        throw REPORT_GONE();
      }
      if (tournament.status !== 'devam_ediyor') throw TOURNAMENT_NOT_RUNNING();
      const role = roleOf(match, tournament, actorId, isAdmin);
      const isReporter = report.reporterDiscordId === actorId;
      const result = {
        winnerId: report.winnerId,
        loserId: report.winnerId === match.player1Id ? match.player2Id : match.player1Id,
        winnerScore: report.winnerScore,
        loserScore: report.loserScore,
        player1Score: report.winnerId === match.player1Id ? report.winnerScore : report.loserScore,
        player2Score: report.winnerId === match.player1Id ? report.loserScore : report.winnerScore,
      };

      if (action === 'onayla') {
        if (role === 'yonetici') {
          return {
            kind: 'kesinlesti',
            ...finalize(guildId, match, {
              result,
              status: 'onaylandi',
              actorId,
              reportId: report.id,
            }),
          };
        }
        if (role === 'oyuncu' && isReporter) {
          throw new UserError(
            'Kendi bildirdiğin sonucu onaylayamazsın.',
            'Rakibinin ✅ Onayla butonuna basmasını bekle.',
          );
        }
        if (role === 'oyuncu') {
          if (report.status === 'itiraz' || match.status === 'itiraz') throw DISPUTED(tournament);
          return {
            kind: 'kesinlesti',
            ...finalize(guildId, match, {
              result,
              status: 'onaylandi',
              actorId,
              reportId: report.id,
            }),
          };
        }
        throw new UserError(
          'Bu sonucu yalnızca rakip oyuncu veya turnuvayı yöneten kişi onaylayabilir.',
          'Kendi maçlarını `/eslesmeler` ile görebilirsin.',
        );
      }

      if (action !== 'itiraz') throw new Error(`Bilinmeyen yanıt: "${action}"`);
      if (role === 'yonetici') {
        throw new UserError(
          'Yönetici olarak itiraz etmene gerek yok.',
          'Doğru sonucu `/sonuc bildir` ile doğrudan kaydedebilirsin.',
        );
      }
      if (role !== 'oyuncu') {
        throw new UserError(
          'Bu sonuca yalnızca rakip oyuncu itiraz edebilir.',
          'Kendi maçlarını `/eslesmeler` ile görebilirsin.',
        );
      }
      if (isReporter) {
        throw new UserError(
          'Kendi bildirimine itiraz edemezsin.',
          `Yanlış bildirdiysen turnuvayı açan kişiye (<@${tournament.createdBy}>) haber ver.`,
        );
      }
      if (report.status === 'itiraz' || match.status === 'itiraz') {
        throw new UserError(
          'Bu sonuca zaten itiraz edildi.',
          'Turnuvayı yöneten kişinin karar vermesini bekle.',
        );
      }
      const tx = repos.transactions.disputeMatchResult(guildId, {
        matchId: match.id,
        reportId: report.id,
        actorId,
        now: isoNow(),
      });
      if (!tx.ok) throw REPORT_GONE();
      return {
        kind: 'itiraz',
        match: repos.matches.findById(guildId, match.id),
        tournament,
        rounds: roundsOf(match),
        reportId: report.id,
      };
    },

    /**
     * `/sonuc duzelt` 1. adım: yalnızca maçta oynamayan turnuva yöneticisi; sebep zorunlu.
     * Bildirilmiş, itirazlı veya kesinleşmiş maç düzeltilebilir; kesinleşmişse kazananın sonraki
     * maçı hâlâ `bekliyor` olmalı. 5 dk geçerli, tek kullanımlık onay oluşturur; veri değişmez.
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, matchId: number, score: string, reason: string }} input
     * @throws {UserError}
     */
    prepareCorrection({ guildId, actorId, isAdmin, matchId, score, reason: rawReason }) {
      const reason = validateReason(rawReason);
      const { match, tournament } = load(guildId, matchId);
      const role = roleOf(match, tournament, actorId, isAdmin);
      if (
        role === 'oyuncu' &&
        isTournamentManager(tournament, { id: actorId, isAdmin: isAdmin === true })
      ) {
        throw OWN_MATCH_AS_MANAGER();
      }
      if (role !== 'yonetici') {
        throw new UserError(
          `Bu turnuvanın sonuçlarını yalnızca onu açan kişi (<@${tournament.createdBy}>) ve sunucu yöneticileri düzeltebilir.`,
          'Sonuç yanlışsa turnuvayı açan kişiye yaz.',
        );
      }
      if (match.status === 'bay') {
        throw new UserError('Bay geçişi düzeltilemez.', 'Yalnızca oynanmış maçlar düzeltilebilir.');
      }
      if (match.status === 'bekliyor') {
        throw new UserError(
          'Bu maçın henüz bildirilmiş bir sonucu yok.',
          'Sonucu `/sonuc bildir` ile kaydedebilirsin.',
        );
      }
      const finalized = FINAL_STATUSES.includes(match.status);
      if (
        finalized
          ? !['devam_ediyor', 'tamamlandi'].includes(tournament.status)
          : tournament.status !== 'devam_ediyor'
      ) {
        throw TOURNAMENT_NOT_RUNNING();
      }
      if (finalized && match.nextMatchId !== null) {
        const next = repos.matches.findById(guildId, match.nextMatchId);
        if (next && next.status !== 'bekliyor') {
          throw new UserError(
            'Kazananın sonraki maçı bildirildi veya oynandı; bu sonuç artık düzeltilemez.',
            'Önce sonraki tur maçını düzeltmelisin.',
          );
        }
      }
      const result = resultFromScore(match, score);
      if (
        finalized &&
        result.winnerId === match.winnerId &&
        result.player1Score === match.player1Score &&
        result.player2Score === match.player2Score
      ) {
        throw new UserError('Yeni sonuç mevcut sonuçla aynı.', 'Düzeltmek istediğin skoru yaz.');
      }

      purgeExpired();
      for (const [key, p] of pendingCorrections) {
        if (p.actorId === actorId && p.matchId === match.id) pendingCorrections.delete(key);
      }
      const token = randomToken();
      const expiresAt = now() + CONFIRM_TIMEOUT_MS;
      pendingCorrections.set(token, {
        guildId,
        actorId,
        matchId: match.id,
        result,
        reason,
        before: {
          status: match.status,
          winnerId: match.winnerId,
          player1Score: match.player1Score,
          player2Score: match.player2Score,
        },
        expiresAt,
      });
      return { token, match, tournament, rounds: roundsOf(match), result, reason, expiresAt };
    },

    /**
     * `/sonuc duzelt` 2. adım: onayı tüketir; yetki ve maçın değişmediği yeniden kontrol edilir.
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, token: string }} input
     * @returns {ResultOutcome}
     * @throws {UserError}
     */
    confirmCorrection({ guildId, actorId, isAdmin, token }) {
      const pending = pendingCorrections.get(token);
      if (!pending || pending.expiresAt <= now()) {
        pendingCorrections.delete(token);
        throw new UserError(
          'Bu onay artık geçerli değil (süresi doldu ya da zaten kullanıldı).',
          '`/sonuc duzelt` komutunu tekrar çalıştır.',
        );
      }
      if (pending.actorId !== actorId || pending.guildId !== guildId) {
        throw new UserError(
          'Bu onay sana ait değil.',
          'Düzeltme için `/sonuc duzelt` komutunu kullan.',
        );
      }
      pendingCorrections.delete(token);
      const { match, tournament } = load(guildId, pending.matchId);
      if (roleOf(match, tournament, actorId, isAdmin) !== 'yonetici') {
        throw new UserError(
          'Bu turnuvanın sonuçlarını artık düzeltemezsin (yetkin değişti).',
          'Turnuvayı açan kişiye veya bir sunucu yöneticisine yaz.',
        );
      }
      const { before } = pending;
      if (
        match.status !== before.status ||
        match.winnerId !== before.winnerId ||
        match.player1Score !== before.player1Score ||
        match.player2Score !== before.player2Score
      ) {
        throw new UserError(
          'Maçın sonucu sen onaylamadan önce değişti.',
          'Güncel durumu `/eslesmeler` ile kontrol edip `/sonuc duzelt` komutunu tekrar çalıştır.',
        );
      }
      const outcome = finalize(guildId, match, {
        result: pending.result,
        status: 'duzeltildi',
        actorId,
        reason: pending.reason,
      });
      return {
        ...outcome,
        previous: {
          winnerId: before.winnerId,
          player1Score: before.player1Score,
          player2Score: before.player2Score,
        },
        reason: pending.reason,
      };
    },

    /**
     * Düzeltmeden vazgeçilir. Başkasının onayına dokunulmaz.
     * @param {{ actorId: string, token: string }} input
     * @returns {boolean}
     */
    discardCorrection({ actorId, token }) {
      const pending = pendingCorrections.get(token);
      if (!pending || pending.actorId !== actorId) return false;
      pendingCorrections.delete(token);
      return pending.expiresAt > now();
    },

    /**
     * `/sonuc` maç önerileri. Yalnızca kolaylıktır; seçilen maç komutta yeniden kontrol edilir.
     * - bildir: kişinin kendi kesinleşmemiş maçları + yönettiği turnuvaların kesinleşmemiş maçları.
     * - duzelt: yönettiği turnuvaların bildirilmiş/itirazlı/kesinleşmiş maçları.
     * @param {{ guildId: string, actorId: string, isAdmin?: boolean, mode: 'bildir' | 'duzelt', query?: string }} input
     * @returns {{ name: string, value: number }[]}
     */
    suggestMatches({ guildId, actorId, isAdmin, mode, query = '' }) {
      const playerId = repos.players.findByDiscordId(actorId)?.id ?? null;
      const rows =
        mode === 'duzelt'
          ? repos.matches.listForResult(guildId, {
              statuses: ['bildirildi', 'itiraz', ...FINAL_STATUSES],
              tournamentStatuses: ['devam_ediyor', 'tamamlandi'],
              managerId: actorId,
              all: isAdmin === true,
            })
          : repos.matches.listForResult(guildId, {
              statuses: [...OPEN_STATUSES],
              tournamentStatuses: ['devam_ediyor'],
              playerId,
              managerId: actorId,
              all: isAdmin === true,
            });
      const needle = foldForSearch(query.trim());
      return rows
        .map((m) => ({
          name: `${m.tournamentName} · ${matchLabel(m, m.rounds)} · ${m.player1Name} vs ${m.player2Name} (${MATCH_STATUS_LABELS[m.status]})`,
          value: m.id,
        }))
        .filter((choice) => foldForSearch(choice.name).includes(needle))
        .slice(0, 25);
    },
  };
}
