import { describe, expect, it } from 'vitest';
import { COLORS } from '../../src/lib/constants.js';
import {
  accountLinkedEmbed,
  countryFlag,
  createEmbed,
  errorEmbed,
  infoEmbed,
  formatRank,
  formatRankRange,
  LIMITS,
  osuProfileLink,
  profileEmbed,
  successEmbed,
  tournamentAnnouncementEmbed,
  tournamentFields,
  truncate,
  verificationEmbed,
  warningEmbed,
} from '../../src/lib/embeds.js';

describe('embeds', () => {
  it('her tür doğru renkte', () => {
    expect(infoEmbed('a').data.color).toBe(COLORS.info);
    expect(successEmbed('a').data.color).toBe(COLORS.success);
    expect(warningEmbed('a').data.color).toBe(COLORS.warning);
    expect(errorEmbed('a', 'b').data.color).toBe(COLORS.error);
  });

  it('altbilgi ve zaman damgası ekler', () => {
    expect(infoEmbed('a').data.footer.text).toBe('Lumia');
    expect(infoEmbed('a', undefined, { tournamentName: 'Kış Kupası' }).data.footer.text).toBe(
      'Lumia • Kış Kupası',
    );
    expect(infoEmbed('a').data.timestamp).toBeDefined();
  });

  it('hata mesajı "ne oldu + ne yapmalısın" içerir', () => {
    const embed = errorEmbed('Turnuva bulunamadı.', 'Listeden seç.');
    expect(embed.data.description).toBe('Turnuva bulunamadı.\n→ Listeden seç.');
    expect(() => errorEmbed('Yalnızca ne oldu')).toThrow();
  });

  it('uzun başlığı 60 karaktere kısaltır', () => {
    const title = infoEmbed('x'.repeat(100)).data.title;
    expect(title).toHaveLength(LIMITS.title);
    expect(title.endsWith('…')).toBe(true);
    expect(truncate('kısa', 60)).toBe('kısa');
  });

  it('25 alandan fazlasına izin vermez', () => {
    const fields = Array.from({ length: 26 }, (_, i) => ({ name: `${i}`, value: 'v' }));
    expect(() => createEmbed({ color: COLORS.info, title: 'a', fields })).toThrow();
  });

  it('toplam 6000 karakteri aşınca hata verir', () => {
    const fields = Array.from({ length: 10 }, () => ({ name: 'a', value: 'x'.repeat(1000) }));
    expect(() => createEmbed({ color: COLORS.info, title: 'a', fields })).toThrow();
  });
});

describe('osu! embed yardımcıları', () => {
  const PROFILE = {
    osuUserId: 7562902,
    username: 'mr_ekk*',
    countryCode: 'AU',
    rank: 1234,
    pp: 1,
    avatarUrl: 'https://a.ppy.sh/7562902',
    location: null,
    interests: null,
  };

  it('ülke kodunu bayrağa çevirir, geçersizde boş döner', () => {
    expect(countryFlag('tr')).toBe('🇹🇷');
    expect(countryFlag('AU')).toBe('🇦🇺');
    expect(countryFlag(null)).toBe('');
    expect(countryFlag('TUR')).toBe('');
  });

  it('profil bağlantısında adı Markdown kaçışlar', () => {
    expect(osuProfileLink(PROFILE)).toBe('🇦🇺 [mr\\_ekk\\*](https://osu.ppy.sh/users/7562902)');
  });

  it('rankı Türkçe biçimde yazar, yoksa yazıyla belirtir', () => {
    expect(formatRank(1234)).toBe('#1.234');
    expect(formatRank(null)).toBe('Rank yok');
  });

  it("doğrulama embed'i osu! pembesi, avatarlı, kodlu ve numaralı", () => {
    const embed = verificationEmbed({
      profile: PROFILE,
      code: 'LUMIA-ABC234',
      expiresAt: new Date('2026-12-16T10:10:00.000Z'),
      settingsUrl: 'https://osu.ppy.sh/home/account/edit',
    }).data;
    expect(embed.color).toBe(COLORS.osu);
    expect(embed.thumbnail.url).toBe(PROFILE.avatarUrl);
    expect(embed.description).toContain('LUMIA-ABC234');
    expect(embed.description).toMatch(/\*\*1\.\*\*[\s\S]*\*\*2\.\*\*[\s\S]*\*\*3\.\*\*/);
    expect(embed.fields[1].value).toContain(`<t:${Date.parse('2026-12-16T10:10:00Z') / 1000}:R>`);
  });

  it("bağlandı embed'i başarı renginde", () => {
    const embed = accountLinkedEmbed(PROFILE).data;
    expect(embed.color).toBe(COLORS.success);
    expect(embed.description).toContain('#1.234');
  });
});

describe('profileEmbed', () => {
  const VIEW = {
    discordId: '300000000000000001',
    osuUserId: 7562902,
    username: 'mrekk',
    countryCode: 'AU',
    osuRank: 1,
    pp: 30123.6,
    avatarUrl: 'https://a.ppy.sh/7562902',
    syncedAt: '2026-12-16T10:00:00.000Z',
    stale: false,
    rating: { elo: 1180, matchesPlayed: 4, wins: 3, losses: 1, rank: 2 },
  };

  it('osu! pembesi, avatar, bayraklı bağlantı ve düzenli alanlar', () => {
    const embed = profileEmbed(VIEW).data;
    expect(embed.color).toBe(COLORS.osu);
    expect(embed.thumbnail.url).toBe(VIEW.avatarUrl);
    expect(embed.description).toContain('🇦🇺 [mrekk](https://osu.ppy.sh/users/7562902)');
    expect(embed.fields.map((f) => f.value)).toEqual([
      '#1',
      '30.124 pp',
      '1180 (sunucuda #2)',
      '3 G / 1 M · %75',
    ]);
    expect(embed.fields.slice(0, 3).every((f) => f.inline)).toBe(true);
  });

  it('maçı olmayan ve rankı olmayan oyuncuyu yazıyla belirtir', () => {
    const embed = profileEmbed({
      ...VIEW,
      osuRank: null,
      pp: null,
      rating: { elo: 1000, matchesPlayed: 0, wins: 0, losses: 0, rank: null },
    }).data;
    expect(embed.fields.map((f) => f.value)).toEqual([
      'Rank yok',
      'Bilinmiyor',
      '1000',
      'Henüz maç yok',
    ]);
  });

  it('güncel olmayan veride uyarı ve son güncelleme zamanı gösterir', () => {
    const embed = profileEmbed({ ...VIEW, stale: true }).data;
    expect(embed.description).toContain('güncel olmayabilir');
    expect(embed.description).toContain(`<t:${Date.parse(VIEW.syncedAt) / 1000}:R>`);
  });
});

describe('turnuva embed yardımcıları', () => {
  const base = {
    id: 1,
    name: 'Kış Kupası',
    description: null,
    status: 'kayit_acik',
    maxParticipants: 16,
    bestOf: 3,
    rankMin: null,
    rankMax: null,
  };

  it('rank aralığını yazar, yoksa "Sınır yok"', () => {
    expect(formatRankRange(1000, 50000)).toBe('#1.000 – #50.000');
    expect(formatRankRange(null, null)).toBe('Sınır yok');
  });

  it('her durum için yazılı rozet gösterir', () => {
    const expected = {
      kayit_acik: '🟢 Kayıt açık',
      kayit_kapali: '🟡 Kayıt kapalı',
      devam_ediyor: '🔵 Devam ediyor',
      tamamlandi: '⚪ Tamamlandı',
      iptal: '🔴 İptal',
    };
    for (const [status, badge] of Object.entries(expected)) {
      expect(tournamentFields({ ...base, status }, 0)[0].value).toBe(badge);
    }
  });

  it('alanlar satır içi: durum, kontenjan, format, rank', () => {
    const fields = tournamentFields(base, 5);
    expect(fields.map((f) => f.value)).toEqual(['🟢 Kayıt açık', '5 / 16', 'BO3', 'Sınır yok']);
    expect(fields.every((f) => f.inline)).toBe(true);
  });

  it('kontenjan dolunca yazıyla belirtilir', () => {
    expect(tournamentFields(base, 16)[1].value).toBe('16 / 16 · dolu');
  });

  it('duyuru embed’i mor, organizatörü gösterir, ad ve açıklama kaçışlı', () => {
    const embed = tournamentAnnouncementEmbed(
      { ...base, name: '*Kupa*', description: '_eğik_', createdBy: '300000000000000001' },
      3,
    ).data;
    expect(embed.color).toBe(COLORS.info);
    expect(embed.title).toBe('🏆 \\*Kupa\\*');
    expect(embed.footer.text).toBe('Lumia • *Kupa*');
    expect(embed.description).toContain('\\_eğik\\_');
    expect(embed.description).toContain('<@300000000000000001>');
    expect(embed.fields[1].value).toBe('3 / 16');
  });

  it('açıklaması olmayan duyuru yalnızca organizatörü gösterir', () => {
    const embed = tournamentAnnouncementEmbed({ ...base, createdBy: '300000000000000001' }, 0).data;
    expect(embed.description).toBe('Organizatör: <@300000000000000001>');
  });
});
