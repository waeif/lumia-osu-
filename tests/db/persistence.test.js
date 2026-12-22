/**
 * Faz 3 kabul kriterleri: bot kapatılıp açıldığında veri korunuyor; aynı oyuncu aynı
 * turnuvaya iki kez eklenemiyor. Gerçek bir dosya veritabanıyla (bellek içi değil) denenir.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initDatabase } from '../../src/db/index.js';
import { GUILD_A } from '../helpers/db.js';

const ORGANIZER = '100000000000000001';
const PLAYER = '200000000000000001';

describe('veri kalıcılığı (kabul kriteri)', () => {
  let dir;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('kapatıp yeniden açınca oyuncu, turnuva ve katılım korunur; migration tekrar çalışmaz', () => {
    dir = mkdtempSync(join(tmpdir(), 'lumia-kalicilik-'));
    const path = join(dir, 'data', 'lumia.db');

    // 1. açılış: şema kurulur, veri yazılır
    const first = initDatabase(path);
    expect(first.applied).toEqual([
      '001_baslangic_semasi.sql',
      '002_eslestirme_ve_mod_elo.sql',
      '003_havuzlar_ve_lobi.sql',
    ]);
    const player = first.repos.players.getOrCreate(PLAYER);
    const tournamentId = first.repos.tournaments.create(GUILD_A, {
      name: 'Kalıcılık Kupası',
      maxParticipants: 8,
      createdBy: ORGANIZER,
    });
    expect(first.repos.participants.add(GUILD_A, tournamentId, player.id, null)).toBe('eklendi');
    first.close();

    // 2. açılış ("bot yeniden başladı")
    const second = initDatabase(path);
    expect(second.applied).toEqual([]);
    expect(second.repos.players.findByDiscordId(PLAYER)?.id).toBe(player.id);
    expect(second.repos.tournaments.findById(GUILD_A, tournamentId)?.name).toBe('Kalıcılık Kupası');
    expect(second.repos.participants.isParticipant(GUILD_A, tournamentId, player.id)).toBe(true);

    // Aynı oyuncu aynı turnuvaya iki kez eklenemez — veritabanı da reddeder
    expect(second.repos.participants.add(GUILD_A, tournamentId, player.id, null)).toBe(
      'zaten_kayitli',
    );
    expect(() =>
      second.db
        .prepare('INSERT INTO tournament_participants (tournament_id, player_id) VALUES (?, ?)')
        .run(tournamentId, player.id),
    ).toThrow(/UNIQUE|PRIMARY KEY/);
    second.close();
  });
});
