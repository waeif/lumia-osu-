# Faz 6 — Turnuva Sonuç Sistemi ve Organizatörsüz Yönetim 🔄

**Hedef:** Faz 5'te üretilen tek eleme ağacında maç sonuçlarını doğrulayarak kaydetmek, kazananı sonraki tura taşımak ve turnuvayı şampiyonla bitirmek. Ayrıca organizatör rolünü kaldırıp yönetimi turnuvayı açan kişiye vermek.
**Ön koşullar:** Faz 5.

> **Plan değişikliği (19.12.2026):** Lumia'nın ana özelliği artık RomAI mantığında **eşleştirme kuyruğu ve osu! lobi otomasyonu** (Faz 7–9). Proje önerisindeki zorunlu kapsam ("tek eleme eşleşmeleri", "maç sonucu kaydetme ve turnuvayı ilerletme") bu fazda tamamlanır; bu yüzden faz kısa tutuldu. Ağaç üretimi (`services/bracket.js`) Faz 5'te `/turnuva baslat` ile birlikte yapıldı.

## Görevler (TODO)

- [x] `services/bracket.js`: ELO'ya göre tohumlama, 2'nin kuvvetine tamamlama (BAY en üst tohumlara), standart yerleşim, tüm turların boş maçları *(Faz 5'te yapıldı)*
- [x] Bay maçları otomatik `bay` durumunda kapanır ve oyuncu ilerler *(Faz 5, `startTournament` transaction'ı)*
- [x] Testler: 2, 3, 5, 8, 13, 16 katılımcı ile ağaç üretimi; tam turnuva simülasyonu *(Faz 5)*
- [x] **Organizatör rolü kalkar:** osu! hesabı bağlı herkes turnuva açabilir; turnuvayı yalnızca **açan kişi** ve "Sunucuyu Yönet" izni olanlar yönetir (kapatma, başlatma, iptal, sonuç onay/düzeltme). `/ayarlar organizator-rolu` kaldırılır; kişi başı en fazla 1 aktif turnuva (spam önleme)
- [ ] `/eslesmeler <turnuva>`: tur tur maç listesi (bekliyor / bildirildi / tamamlandı / bay), kişinin kendi maçı vurgulu
- [ ] `/sonuc bildir <mac> <skor>`: yalnızca maçın oyuncuları; kazanan skordan anlaşılır; skor BO'ya uygun olmalı (BO5 → 3-0, 3-1, 3-2)
- [ ] Bildirim sonrası rakibe **Onayla / İtiraz et** butonları; onayda kazanan sonraki maça yerleşir (mevcut `confirmMatchResult` transaction'ı)
- [ ] İtirazda turnuva yöneticisine bildirim; `/sonuc duzelt` yalnızca yönetici, sebep zorunlu; sonraki maç oynanmışsa engellenir
- [ ] Final bitince şampiyon duyurusu (özel embed) ve turnuva duyurusu ⚪ Tamamlandı
- [ ] Testler: bildir → onayla → ilerle; itiraz → düzelt; başkasının maçına bildirim reddi

## 4 İlke Kontrolü

- **Güvenlik:** Oyuncu başkasının maçına sonuç bildiremez; kazanan yalnızca maçın iki oyuncusundan biri olabilir; tamamlanmış maç yalnızca turnuva yöneticisi tarafından, kayıt altında düzeltilir. Yönetim yetkisi (açan kişi / sunucu yöneticisi) her çağrıda sunucu tarafında kontrol edilir.
- **Performans:** Ağaç bir kez üretildi, her sonuçta yeniden hesaplanmaz; sonuç kaydı + ilerletme tek transaction.
- **UX:** Oyuncu kendi maçını `/eslesmeler`'de kolayca bulur; sonuç bildirirken maç otomatik tamamlamayla seçilir.
- **Arayüz Tasarımı:** Tur başlıkları ("Çeyrek Final", "Yarı Final", "Final"), kod bloğu içinde hizalı metin; şampiyon için özel embed.

## Kabul Kriterleri

- [ ] Turnuva başladığında doğru katılımcılarla eşleşmeler oluşuyor *(başarı ölçütü)*
- [ ] Onaylanan sonuç kaydediliyor ve turnuva doğru ilerliyor *(başarı ölçütü)*
- [ ] Organizatör rolü olmadan: turnuvayı açan kişi yönetebiliyor, başka bir oyuncu yönetemiyor
