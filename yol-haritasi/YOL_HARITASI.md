# Lumia — Yol Haritası (Ana Dizin)

> **Token dostu kullanım:** Bu dosya yalnızca özet ve dizindir. AI asistanına bir görev verirken
> **sadece bu dosyayı + üzerinde çalışılan tek faz dosyasını** bağlama ekle. Diğer faz dosyalarını ekleme.
> Kurallar `.cursor/rules/` içinden otomatik yüklenir.

## Proje Özeti

Lumia, osu! oyuncuları için Discord üzerinden çalışan bir turnuva yönetimi ve rekabetçi eşleştirme botudur. Oyuncular osu! hesaplarını bağlar, turnuvalara katılır, tek eleme usulü eşleşir; sonuçlar onaylanır, ELO benzeri puan güncellenir ve sıralama Discord'da gösterilir.

**Kapsam sınırı:** İlk sürüm yalnızca Discord botudur. Web sitesi / web paneli yoktur.

## Fazlar

Durum: ✅ Tamamlandı · 🔄 Devam ediyor · ⬜ Başlanmadı

| Faz | Dosya | Konu | Durum |
|---|---|---|---|
| 1 | [faz-1.md](faz-1.md) | Analiz ve tasarım: komutlar, veri modeli, durumlar | ✅ |
| 2 | [faz-2.md](faz-2.md) | Proje altyapısı: Node.js, discord.js, komut sistemi | ✅ |
| 3 | [faz-3.md](faz-3.md) | Veritabanı: SQLite tabloları ve veri katmanı | 🔄 |
| 4 | [faz-4.md](faz-4.md) | osu! API v2 entegrasyonu ve hesap bağlama | ⬜ |
| 5 | [faz-5.md](faz-5.md) | Turnuva modülü: oluşturma, kayıt, başlatma | ⬜ |
| 6 | [faz-6.md](faz-6.md) | Eşleşme ve sonuç sistemi (tek eleme) | ⬜ |
| 7 | [faz-7.md](faz-7.md) | ELO puanlama ve oyuncu sıralaması | ⬜ |
| 8 | [faz-8.md](faz-8.md) | Yetkilendirme, hata yönetimi ve testler | ⬜ |
| 9 | [faz-9.md](faz-9.md) | İstatistik ve maç geçmişi komutları | ⬜ |
| 10 | [faz-10.md](faz-10.md) | Barındırma, gerçek sunucuda kurulum ve sunum | ⬜ |

Faz 1–8 ve Faz 10, proje önerisindeki 9 geliştirme aşamasıyla aynı sıradadır. Faz 9, önerideki "zaman kalırsa" listesinden alınan istatistik özelliğidir; barındırmadan önce yapılır ki canlı demoda gösterilebilsin.

## Fazlar Arası Bağımlılık

```
Faz 1 → Faz 2 → Faz 3 → Faz 4 → Faz 5 → Faz 6 → Faz 7 → Faz 8 → Faz 9 → Faz 10
```

Faz 8'deki yetki ve hata kuralları baştan uygulanır; Faz 8 bunları **tamamlar ve test eder**.

## Teslim İçin Zorunlu Kapsam (proje önerisi §5)

1. Bot gerçek bir Discord sunucusunda çalışıyor → Faz 2, 10
2. Oyuncu kaydı ve osu! hesap bağlama → Faz 4
3. Kalıcı veri saklama → Faz 3
4. Turnuva oluşturma ve katılımcı kaydı → Faz 5
5. Tek eleme eşleşmeleri → Faz 6
6. Maç sonucu kaydetme ve turnuvayı ilerletme → Faz 6
7. Temel ELO puanlama ve sıralama → Faz 7
8. Yetkilendirme, hata yönetimi, temel testler → Faz 8

## Zaman Kalırsa (Faz 10 sonrası — zorunlu kapsam bitmeden başlanmaz)

- [ ] Takım turnuvası formatları
- [ ] Mappool yönetim araçları
- [ ] Performansa dayalı ayrıntılı eşleştirme
- [ ] Çift eleme / round robin gibi ek formatlar

## Her Faz Dosyasının Şablonu

1. **Hedef** — fazın amacı
2. **Ön koşullar**
3. **Görevler (TODO)** — küçük, tek başına test edilebilir adımlar
4. **4 İlke Kontrolü** — Güvenlik / Performans / UX / Discord Arayüz Tasarımı
5. **Kabul kriterleri** — proje önerisi §10'daki başarı ölçütleriyle bağlantılı

## Çalışma Akışı (her görev için)

1. Faz dosyasından **tek bir** `- [ ]` görevi seç.
2. AI'a: `YOL_HARITASI.md` + `faz-N.md` + görev metni ver.
3. AI büyük değişiklikte önce plan sunar; onaydan sonra kod yazar.
4. Kodu oku, test sunucusunda dene, `npm test` çalıştır.
5. Kutuyu `- [x]` yap, `[Faz N] ...` mesajıyla commit at ve push et.
6. Oturum biterken kaldığın yeri `DEVAM.md` dosyasına yaz.
