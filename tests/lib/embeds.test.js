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
  participantListEmbed,
  profileEmbed,
  successEmbed,
  tournamentAnnouncementEmbed,
  tournamentFields,
  tournamentInfoEmbed,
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
    ratings: {
      '1v1': { elo: 1180, matchesPlayed: 4, wins: 3, losses: 1, rank: 2 },
      '2v2': { elo: 1000, matchesPlayed: 0, wins: 0, losses: 0, rank: null },
    },
  };

  it('osu! pembesi, avatar, bayraklı bağlantı ve düzenli alanlar', () => {
    const embed = profileEmbed(VIEW).data;
    expect(embed.color).toBe(COLORS.osu);
    expect(embed.thumbnail.url).toBe(VIEW.avatarUrl);
    expect(embed.description).toContain('🇦🇺 [mrekk](https://osu.ppy.sh/users/7562902)');
    expect(embed.fields.map((f) => [f.name, f.value])).toEqual([
      ['🌍 Global rank', '#1'],
      ['🎯 Performans', '30.124 pp'],
      ['📈 ⚔️ 1v1 ELO', '**1180** · sunucuda #2 · 3 G / 1 M · %75 kazanma'],
      ['📈 👥 2v2 ELO', '**1000** · henüz maç yok'],
    ]);
    expect(embed.fields.slice(0, 2).every((f) => f.inline)).toBe(true);
  });

  it('maçı olmayan ve rankı olmayan oyuncuyu yazıyla belirtir', () => {
    const embed = profileEmbed({
      ...VIEW,
      osuRank: null,
      pp: null,
    }).data;
    expect(embed.fields.map((f) => f.value).slice(0, 2)).toEqual(['Rank yok', 'Bilinmiyor']);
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

describe('participantListEmbed', () => {
  const tournament = { id: 1, name: 'Kış Kupası', status: 'kayit_acik', maxParticipants: 16 };
  const page = (items, extra = {}) => ({
    items,
    total: items.length,
    page: 1,
    pageSize: 10,
    pageCount: 1,
    ...extra,
  });
  const item = (osuUsername, elo, osuRankAtJoin, seed = null) => ({
    osuUsername,
    elo,
    osuRankAtJoin,
    seed,
  });
  // Yalnızca baştaki/sondaki satır sonu kırpılır; satır başı boşlukları hizalamanın parçasıdır.
  const tableLines = (description) =>
    description
      .split('```')[1]
      .replace(/^\n|\n$/g, '')
      .split('\n');

  it('kod bloğunda hizalı tablo: her satır aynı genişlikte', () => {
    const embed = participantListEmbed(
      tournament,
      page([item('mrekk', 1450, 1), item('oyuncu_uzun_adi1', 1000, 2500), item('x', 980, null)]),
    ).data;
    const lines = tableLines(embed.description);
    expect(lines[0]).toMatch(/#\s+Oyuncu\s+ELO\s+Rank/);
    expect(new Set(lines.map((l) => l.length)).size).toBe(1);
    expect(lines[1]).toMatch(/^ 1 {2}mrekk/);
    expect(lines[2]).toContain('oyuncu_uzun_ad…'); // 15 karaktere kısaltılır
    expect(lines[3].trim().endsWith('—')).toBe(true); // rank yok
    expect(embed.color).toBe(COLORS.info);
    expect(embed.footer.text).toBe('Lumia • Kış Kupası');
  });

  it('ters tırnak kod bloğunu kapatamaz', () => {
    const { description } = participantListEmbed(tournament, page([item('a```b', 1000, 1)])).data;
    expect(description.match(/```/g)).toHaveLength(2);
  });

  it('sıra numarası sayfaya göre devam eder; seribaşı varsa o gösterilir', () => {
    const second = participantListEmbed(
      tournament,
      page([item('a', 1000, 1)], { page: 2, pageCount: 2, total: 11 }),
    ).data.description;
    expect(tableLines(second)[1]).toMatch(/^11 {2}a/);
    expect(second).toContain("Sıra: sunucu ELO'su");

    const seeded = participantListEmbed(
      { ...tournament, status: 'devam_ediyor' },
      page([item('a', 1000, 1, 3)]),
    ).data.description;
    expect(tableLines(seeded)[1]).toMatch(/^ 3 {2}a/);
    expect(seeded).toContain('Sıra: seribaşı');
  });

  it('durum ve sayı yazıyla; boş listede bir sonraki adımı söyler', () => {
    const { description } = participantListEmbed(tournament, page([])).data;
    expect(description).toContain('🟢 Kayıt açık');
    expect(description).toContain('0 / 16');
    expect(description).toContain('/turnuva katil');
    const closed = participantListEmbed({ ...tournament, status: 'iptal' }, page([])).data;
    expect(closed.description).not.toContain('/turnuva katil');
  });
});

describe('tournamentInfoEmbed', () => {
  const base = {
    id: 1,
    name: 'Kış Kupası',
    description: '**Kurallar** #kurallar',
    status: 'kayit_acik',
    maxParticipants: 16,
    bestOf: 5,
    rankMin: 1000,
    rankMax: 50000,
    createdBy: '300000000000000001',
    cancelReason: null,
    createdAt: '2026-12-19T12:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  };
  const field = (embed, name) => embed.fields.find((f) => f.name.includes(name))?.value;

  it('durum, kontenjan, BO, rank, organizatör ve oluşturulma zamanı', () => {
    const embed = tournamentInfoEmbed(base, 3).data;
    expect(embed.color).toBe(COLORS.info);
    expect(embed.title).toBe('🏆 Kış Kupası');
    expect(embed.description).toContain('Organizatör: <@300000000000000001>');
    expect(embed.description).toContain('\\*\\*Kurallar\\*\\*');
    expect(embed.fields.slice(0, 4).map((f) => f.value)).toEqual([
      '🟢 Kayıt açık',
      '3 / 16',
      'BO5',
      '#1.000 – #50.000',
    ]);
    const unix = Date.parse(base.createdAt) / 1000;
    expect(field(embed, 'Zaman')).toBe(`Oluşturuldu: <t:${unix}:f>`);
    expect(field(embed, 'İptal')).toBeUndefined();
    expect(embed.footer.text).toBe('Lumia • Kış Kupası');
  });

  it('başlayan ve biten turnuvada zaman çizelgesi tamamlanır', () => {
    const embed = tournamentInfoEmbed(
      {
        ...base,
        status: 'tamamlandi',
        startedAt: '2026-12-20T12:00:00.000Z',
        finishedAt: '2026-12-21T12:00:00.000Z',
      },
      16,
    ).data;
    const timeline = field(embed, 'Zaman');
    expect(timeline).toContain('Başladı: <t:');
    expect(timeline).toContain('Bitti: <t:');
    expect(embed.fields[0].value).toBe('⚪ Tamamlandı');
  });

  it('iptal edilen turnuvada iptal zamanı ve kaçışlı sebep gösterilir', () => {
    const embed = tournamentInfoEmbed(
      {
        ...base,
        status: 'iptal',
        cancelReason: '_yetersiz_ katılım',
        finishedAt: '2026-12-20T12:00:00.000Z',
      },
      1,
    ).data;
    expect(field(embed, 'Zaman')).toContain('İptal edildi: <t:');
    expect(field(embed, 'İptal sebebi')).toBe('\\_yetersiz\\_ katılım');
  });
});
