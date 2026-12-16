import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findSecretKey } from '../../../src/db/repositories/auditRepository.js';
import { createTestDb, GUILD_A } from '../../helpers/db.js';

const ACTOR = '100000000000000001';

let t, audit;
beforeEach(() => {
  t = createTestDb();
  audit = t.repos.audit;
});
afterEach(() => t.close());

const rows = () =>
  t.db
    .prepare(
      'SELECT guild_id, actor_discord_id, action, target_type, target_id, details FROM audit_log',
    )
    .all();

describe('auditRepository', () => {
  it('kaydı yazar, details JSON olarak saklanır', () => {
    const id = audit.log({
      guildId: GUILD_A,
      actorId: ACTOR,
      action: 'turnuva_olustur',
      targetType: 'tournament',
      targetId: 7,
      details: { name: 'Kış Kupası', maxParticipants: 16 },
    });

    expect(id).toBeGreaterThan(0);
    expect(rows()).toEqual([
      {
        guild_id: GUILD_A,
        actor_discord_id: ACTOR,
        action: 'turnuva_olustur',
        target_type: 'tournament',
        target_id: 7,
        details: '{"name":"Kış Kupası","maxParticipants":16}',
      },
    ]);
  });

  it('isteğe bağlı alanlar boş bırakılabilir (sunucudan bağımsız işlem)', () => {
    audit.log({ guildId: null, actorId: ACTOR, action: 'hesap_kaldir' });
    expect(rows()[0]).toMatchObject({ guild_id: null, target_id: null, details: null });
  });

  it('details içinde gizli alan varsa hiçbir şey yazmaz', () => {
    expect(() =>
      audit.log({
        guildId: GUILD_A,
        actorId: ACTOR,
        action: 'hesap_bagla',
        details: { osuUserId: 1, verifyCode: 'LUMIA-AB12' },
      }),
    ).toThrow(/gizli/);
    expect(rows()).toEqual([]);
  });
});

describe('findSecretKey', () => {
  it.each([
    [{ token: 'x' }, 'token'],
    [{ accessToken: 'x' }, 'accessToken'],
    [{ osu: { clientSecret: 'x' } }, 'clientSecret'],
    [{ list: [{ Authorization: 'x' }] }, 'Authorization'],
    [{ code: 'x' }, 'code'],
  ])('%j içinde gizli alanı bulur', (details, key) => {
    expect(findSecretKey(details)).toBe(key);
  });

  it('zararsız alanlara izin verir', () => {
    expect(findSecretKey({ countryCode: 'TR', name: 'Kupa', score: '2-1' })).toBeNull();
    expect(findSecretKey(null)).toBeNull();
  });
});
