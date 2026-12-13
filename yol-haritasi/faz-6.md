# Faz 6 — Eşleşme ve Sonuç Sistemi (Tek Eleme) ⬜

**Hedef:** Turnuva başladığında doğru tek eleme ağacını üretmek, maç sonuçlarını doğrulayarak kaydetmek ve kazananları bir sonraki tura taşımak.
**Ön koşullar:** Faz 5.

## Görevler (TODO)

- [ ] `services/bracket.js` — saf (veritabanından bağımsız) fonksiyonlar:
  - [ ] Katılımcıları ELO'ya göre tohumla (seed 1 en yüksek)
  - [ ] En yakın 2'nin kuvvetine tamamla; eksik yerler **bay (BYE)** olur, baylar en üst tohumlara verilir
  - [ ] Standart tohum yerleşimi (1–16, 8–9 … şeklinde) ile ilk tur eşleşmeleri
  - [ ] Tüm turların boş maç kayıtlarını önceden oluştur
- [ ] Bay maçları otomatik `bay` durumunda kapanır ve oyuncu ilerler (ELO'yu etkilemez)
- [ ] `/eslesmeler`: tur tur maç listesi (bekliyor / bildirildi / tamamlandı)
- [ ] `/sonuc bildir <mac> <kazanan> <skor>`: yalnızca o maçın oyuncuları veya organizatör
- [ ] Bildirim sonrası rakibe **Onayla / İtiraz et** butonları
- [ ] Rakip onaylarsa veya organizatör `/sonuc onayla` derse: kazanan kaydedilir, bir sonraki maça yerleştirilir (transaction)
- [ ] İtiraz durumunda organizatöre bildirim; `/sonuc duzelt` yalnızca organizatör, sebep zorunlu
- [ ] Düzeltme, sonraki turda maç oynanmışsa engellenir veya zincirleme geri alma uyarısı verilir
- [ ] Final bitince turnuva `tamamlandi`, şampiyon duyurusu
- [ ] Testler: 2, 3, 5, 8, 13, 16 katılımcı ile ağaç üretimi; tam turnuva simülasyonu

## 4 İlke Kontrolü

- **Güvenlik:** Bir oyuncu başkasının maçına sonuç bildiremez; kazanan yalnızca maçın iki oyuncusundan biri olabilir; tamamlanmış maç yalnızca organizatör tarafından, kayıt altında düzeltilir.
- **Performans:** Ağaç bir kez üretilir, her sonuçta yeniden hesaplanmaz; sonuç kaydı + ilerletme tek transaction.
- **UX:** Oyuncu kendi maçını `/eslesmeler`'de kolayca bulur (kendi maçı vurgulu); sonuç bildirirken maç ve rakip otomatik tamamlamayla seçilir.
- **Arayüz Tasarımı:** Tur başlıkları ("Çeyrek Final", "Yarı Final", "Final"), kod bloğu içinde hizalı metin ağaç görünümü; şampiyon için özel embed.

## Kabul Kriterleri

- [ ] Turnuva başladığında doğru katılımcılarla eşleşmeler oluşuyor *(başarı ölçütü)*
- [ ] Onaylanan sonuç kaydediliyor ve turnuva doğru ilerliyor *(başarı ölçütü)*
- [ ] 5 kişilik turnuvada 3 bay doğru dağıtılıyor (test)
