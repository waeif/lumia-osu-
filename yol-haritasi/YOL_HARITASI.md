# Lumia — Yol Haritası (Ana Dizin)

> **Token dostu kullanım:** Bu dosya yalnızca özet ve dizindir. AI asistanına bir görev verirken
> **sadece bu dosyayı + üzerinde çalışılan tek faz dosyasını** bağlama ekle. Diğer faz dosyalarını ekleme.
> Kurallar `.cursor/rules/` içinden otomatik yüklenir.

## Proje Özeti

Lumia, osu! oyuncuları için Discord ve osu! içinde çalışan bir rekabetçi eşleştirme ve turnuva botudur. Oyuncular osu! hesaplarını bağlar, Discord'da `/eslestir` ile 1v1 veya 2v2 kuyruğuna girer ve ELO'su yakın rakiplerle eşleşir. Lumia osu!'da lobi açar; oyuncular ELO'ya yakın mappool'lardan birini oylar, roll ile ilk seçimi belirler, ban/pick yapar; skorlar osu!'dan okunur ve ELO güncellenir (RomAI mantığı). Tek eleme turnuva modülü yazıldı ama varsayılan olarak **kapalıdır** (21.12.2026 kararı, aşağıda).

**Kapsam sınırı:** İlk sürüm yalnızca Discord botudur. Web sitesi / web paneli yoktur.

## Fazlar

Durum: ✅ Tamamlandı · 🔄 Devam ediyor · ⬜ Başlanmadı

| Faz | Dosya | Konu | Durum |
|---|---|---|---|
| 1 | [faz-1.md](faz-1.md) | Analiz ve tasarım: komutlar, veri modeli, durumlar | ✅ |
| 2 | [faz-2.md](faz-2.md) | Proje altyapısı: Node.js, discord.js, komut sistemi | ✅ |
| 3 | [faz-3.md](faz-3.md) | Veritabanı: SQLite tabloları ve veri katmanı | ✅ |
| 4 | [faz-4.md](faz-4.md) | osu! API v2 entegrasyonu ve hesap bağlama | ✅ |
| 5 | [faz-5.md](faz-5.md) | Turnuva modülü: oluşturma, kayıt, başlatma (+ ağaç üretimi) | ✅ (Discord denemesi bekleniyor) |
| 6 | [faz-6.md](faz-6.md) | Turnuva sonuç sistemi, organizatörsüz yönetim | ✅ (Discord denemesi bekleniyor) |
| 7 | [faz-7.md](faz-7.md) | ELO puanlama, sıralama ve eşleştirme kuyruğu (1v1/2v2) | ✅ |
| 8 | [faz-8.md](faz-8.md) | Mappool'lar ve osu! lobisi (IRC): lobi, havuz oylaması, roll | ✅ |
| 9 | [faz-9.md](faz-9.md) | Ban/pick, otomatik skor ve sonuç; yetki, hata, testler | ✅ (son lobi değişikliklerinin denemesi bekleniyor) |
| 10 | [faz-10.md](faz-10.md) | Barındırma, gerçek sunucuda kurulum ve sunum | 🔄 (sunucu kurulumu ve canlı demo kaldı) |

> **Plan değişikliği (19.12.2026):** Faz 5 sırasında ana özellik RomAI mantığında eşleştirme kuyruğu ve osu! lobi otomasyonu olarak değiştirildi. Faz 1–5 olduğu gibi korundu; kalan işler Faz 6–10'a sığdırıldı. Eski Faz 8'in (yetki/hata/test) kalan maddeleri Faz 9'a, eski Faz 9'un istatistik komutları "Zaman Kalırsa" listesine taşındı. Organizatör rolü kaldırılıyor (Faz 6): turnuvayı açan kişi ve sunucu yöneticileri yönetir.

> **Plan değişikliği (21.12.2026):** Turnuva komutları kullanılmayacak; herkes `/eslestir` ile sıraya girer ve otomatik eşleşir. `/turnuva`, `/eslesmeler`, `/sonuc` **silinmez, kapatılır** (Faz 7 ilk görev): Discord'a kaydedilmez, tek ayarla geri açılır; kod ve testler kalır. ELO yalnızca eşleştirme maçlarından hesaplanır. **Açık konu:** aşağıdaki zorunlu kapsamın 4, 5 ve 6. maddeleri turnuva içeriyor; öğrenci bunu öğretmenine soracak.

## Fazlar Arası Bağımlılık

```
Faz 1 → Faz 2 → Faz 3 → Faz 4 → Faz 5 → Faz 6 → Faz 7 → Faz 8 → Faz 9 → Faz 10
```

Yetki ve hata kuralları baştan uygulanır; Faz 9 bunları **tamamlar ve test eder**.

## Teslim İçin Zorunlu Kapsam (proje önerisi §5)

1. Bot gerçek bir Discord sunucusunda çalışıyor → Faz 2, 10
2. Oyuncu kaydı ve osu! hesap bağlama → Faz 4
3. Kalıcı veri saklama → Faz 3
4. Turnuva oluşturma ve katılımcı kaydı → Faz 5
5. Tek eleme eşleşmeleri → Faz 5 (ağaç), Faz 6
6. Maç sonucu kaydetme ve turnuvayı ilerletme → Faz 6 (turnuva), Faz 9 (lobiden otomatik)
7. Temel ELO puanlama ve sıralama → Faz 7
8. Yetkilendirme, hata yönetimi, temel testler → her fazda; Faz 9'da tamamlanır

## Zaman Kalırsa (Faz 10 sonrası — zorunlu kapsam bitmeden başlanmaz)

- [ ] Takım turnuvası formatları
- [ ] 2v2'de arkadaşla birlikte kuyruğa girme (parti)
- [ ] İstatistik komutları (eski Faz 9): `/istatistik`, `/kafa-kafaya`, `/sunucu-istatistik`
- [ ] Sunucular arası ortak kuyruk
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
