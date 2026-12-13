# Faz 7 — ELO Puanlama ve Oyuncu Sıralaması ⬜

**Hedef:** Onaylanan her maçtan sonra oyuncu puanlarını anlaşılır ve test edilebilir bir ELO formülüyle güncellemek ve sıralamayı göstermek.
**Ön koşullar:** Faz 6.

## Puanlama Kuralları (ilk sürüm)

- Başlangıç puanı: **1000**
- Beklenen skor: `E = 1 / (1 + 10^((Rakip − Oyuncu) / 400))`
- Yeni puan: `R' = R + K × (S − E)` — `S` kazanınca 1, kaybedince 0
- `K = 32` (oyuncunun ilk 10 maçında `K = 40`)
- Puanlar tam sayıya yuvarlanır; bay maçları ve iptal edilen turnuvalar puanı **etkilemez**
- Kurallar test sürecinde gözden geçirilip `docs/puanlama.md` dosyasına yazılır

## Görevler (TODO)

- [ ] `services/elo.js`: saf fonksiyon `hesapla(oyuncu, rakip, sonuc)` + birim testleri
- [ ] Sonuç onaylandığında puan güncelleme ve `rating_history` kaydı aynı transaction'da
- [ ] Sonuç düzeltilirse eski puan değişimini geri al, yenisini uygula
- [ ] `/siralama [sayfa]`: sunucudaki ilk 10 oyuncu, sayfa butonları
- [ ] `/gecmis [kullanici]`: son 10 maç, rakip, sonuç, puan değişimi (+/−)
- [ ] `/profil` içine ELO, sıra ve kazanma oranı eklenmesi
- [ ] Tohumlama (Faz 6) artık ELO'yu kullanıyor — kontrol testi

## 4 İlke Kontrolü

- **Güvenlik:** Puan yalnızca onaylanmış sonuçtan değişir; elle puan değiştirme komutu yok (yalnızca sonuç düzeltme ile, kayıt altında).
- **Performans:** Sıralama `rating` indeksiyle sorgulanır; sayfa başına 10 kayıt.
- **UX:** Puan değişimi maç sonu mesajında gösterilir ("+16 → 1016"); formül `docs/puanlama.md`'de sade dille açıklanır.
- **Arayüz Tasarımı:** Sıralamada ilk üçe 🥇🥈🥉, sabit genişlikli hizalı tablo; artışlar yeşil, düşüşler kırmızı simgeyle.

## Kabul Kriterleri

- [ ] Maç sonucuna göre oyuncu puanları güncelleniyor *(başarı ölçütü)*
- [ ] Eşit puanlı ve 10+ maç oynamış iki oyuncuda kazanan +16, kaybeden −16 alıyor (test)
- [ ] Sonuç düzeltildiğinde puanlar doğru geri alınıp yeniden hesaplanıyor (test)
