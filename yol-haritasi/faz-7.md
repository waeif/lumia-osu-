# Faz 7 — ELO Puanlama ve Eşleştirme Kuyruğu (1v1 / 2v2) ✅ (Discord denemesi bekleniyor)

**Hedef:** Oyuncuların Discord'dan `/eslestir` ile kuyruğa girip ELO'su yakın bir rakiple (1v1) veya takımla (2v2) otomatik eşleşmesi; maç sonucuna göre ELO'nun güncellenmesi ve sıralamanın gösterilmesi. Mantık RomAI'deki eşleştirmeye dayanır; kod Lumia kurallarıyla sıfırdan yazılır.
**Ön koşullar:** Faz 6.

> **Karar (21.12.2026, öğrenci onayladı):** Turnuva komutları silinmeden kapatılır; ELO yalnızca eşleştirme maçlarından hesaplanır. Migration `002` dahil bu fazın planı onaylandı.

## Puanlama Kuralları

- Başlangıç puanı **1000** (Faz 8'de **1450** oldu), taban **100**; her mod (1v1, 2v2) için **ayrı ELO**
- Beklenen skor: `E = 1 / (1 + 10^((Rakip − Oyuncu) / 400))`; yeni puan: `R' = R + K × (S − E)`
- `K = 32` (moddaki ilk 10 maçta `K = 40`); puanlar tam sayıya yuvarlanır
- 2v2: rakip puanı karşı takımın ortalaması, her oyuncu kendi puanıyla hesaplanır
- Bay maçları, iptal edilen maçlar ve hükmen olmayan teknik iptaller puanı **etkilemez**; hükmen kaybeden normal kayıp sayılır
- Kurallar `docs/puanlama.md` dosyasında sade dille açıklanır

## Eşleştirme Kuralları (RomAI mantığı)

- Kuyruk sunucu bazlıdır (yalnızca aynı sunucudaki oyuncular eşleşir) ve bellekte tutulur; bot yeniden başlarsa kuyruk boşalır ve oyunculara söylenir
- 1v1: ELO farkı **≤ 100** ise eşleşir; her 30 sn beklemede aralık **+25** genişler (en fazla **300**)
- 2v2: tek başına gelen oyuncular ELO'su en yakın olanlarla takım olur (takım içi fark ≤ 200); takım ortalamaları 1v1 kuralıyla eşleşir
- Son maçtaki rakiple hemen tekrar eşleşilmez; zaten maçta olan oyuncu kuyruğa giremez

## Görevler (TODO)

- [x] Turnuva komutlarını kapat: `/turnuva`, `/eslesmeler`, `/sonuc` tek ayarla (varsayılan kapalı) ne Discord'a kaydedilir ne çalıştırılır; kod ve testler kalır. Kullanıcı metinlerinde kapalı komutlara yönlendirme kalmaz
- [x] Migration `002`: `player_ratings` ve `rating_history`'ye `mode` (`1v1`/`2v2`); `ranked_matches` ve `ranked_match_players` tabloları (durum: `lobi_bekliyor` → `devam_ediyor` → `tamamlandi` / `iptal`)
- [x] `services/elo.js`: saf fonksiyonlar (1v1 ve takım) + birim testleri
- [x] Eşleştirme maçının sonucu onaylanınca ELO güncellemesi ve `rating_history` aynı transaction'da (turnuva maçları ELO'yu etkilemez)
- [x] `services/matchmaking.js`: saf eşleştirme fonksiyonları (1v1, 2v2 takım kurma, bekleme süresine göre genişleyen aralık, tekrar eşleşme engeli) + testler
- [x] Kuyruk servisi: 5 sn'de bir tarama; eşleşmede `ranked_matches` kaydı (tek transaction) ve kuyruktan çıkarma
- [x] `/ayarlar eslestirme-kanali <kanal>` ("Sunucuyu Yönet"): eşleşme duyurularının gideceği kanal
- [x] `/eslestir mod:<1v1|2v2>`: bağlı hesap şart; kuyruğa girer, tahmini aralık ve bekleyen sayısı gösterilir; ❌ Kuyruktan çık butonu
- [x] `/kuyruk ayril` ve `/kuyruk durum`
- [x] Eşleşme duyurusu: oyuncular, ELO'lar, mod; oyunculara bahsetme yalnızca eşleşen kişiler için (`allowedMentions.users`)
- [x] Geçici sonuç yolu (lobi otomasyonu gelene kadar ve yedek olarak): `/mac sonuc <skor>` + rakip onayı → ELO
- [x] `/siralama [mod] [sayfa]`, `/gecmis [kullanici]`, `/profil` içine mod bazlı ELO, sıra ve kazanma oranı

## 4 İlke Kontrolü

- **Güvenlik:** Puan yalnızca onaylanmış/otomatik okunmuş sonuçtan değişir; elle puan değiştirme komutu yok. Kuyruğa girme/çıkma yalnızca kişinin kendisi için. Tüm sorgular `guild_id` ile sınırlı.
- **Performans:** Eşleştirme saf fonksiyon, kuyrukta O(n log n) (ELO'ya göre sıralı tarama); tarama sırasında yalnızca eşleşme olduğunda veritabanına yazılır. Sıralama `(guild_id, mode, elo)` indeksiyle.
- **UX:** Kuyrukta beklerken ne kadar beklediği ve aralığın genişlediği görünür; eşleşince kişi etiketlenir; kuyruktan tek tıkla çıkılır.
- **Arayüz Tasarımı:** Kuyruk ve eşleşme embed'lerinde mod rozeti (⚔️ 1v1 / 👥 2v2); sıralamada 🥇🥈🥉, hizalı tablo; puan değişimi "+16 → 1016".

## Kabul Kriterleri

- [x] Maç sonucuna göre oyuncu puanları güncelleniyor *(başarı ölçütü)* — `tests/services/rankedMatchService.test.js`, `tests/commands/mac.test.js`
- [x] İki oyuncu `/eslestir mod:1v1` yazınca ELO'ları yakınsa eşleşip duyuru alıyor — testte ✅ (`queueService`, `matchAnnouncer`); oyun testinde denendi (29.12.2026)
- [x] Eşit puanlı ve 10+ maç oynamış iki oyuncuda kazanan +16, kaybeden −16 alıyor (test) — `elo.test.js`, `mac.test.js`
- [x] 4 tek oyuncudan dengeli 2v2 takımları kuruluyor (test) — `matchmaking.test.js`
