# Faz 9 — Ban/Pick, Maç Sonucu ve Sağlamlaştırma ⬜

**Hedef:** Lobide ban/pick sırasını yönetmek, skorları osu!'dan otomatik okuyup maçı BO kuralıyla bitirmek, sonucu ELO'ya yansıtmak; ardından yetki, hata yönetimi ve testleri tamamlamak.
**Ön koşullar:** Faz 8.

> Eski Faz 8'in (yetkilendirme, hata yönetimi, testler) kalan maddeleri bu fazın ikinci yarısına taşındı; temel kuralları Faz 2–5'te zaten uygulandı. Eski Faz 9'daki istatistik komutları "Zaman Kalırsa" listesine alındı.

## Maç Kuralları

- Format: 1v1 ve 2v2 **BO7** (4 kazanan); her iki taraf 1 ban; seçimler sırayla, ilk seçim roll'u kazananda
- Seçim/ban süresi **90 sn**; süre dolarsa ban atlanır, seçimde kalan haritalardan rastgele biri oynatılır
- Her harita: `!mp map`, `!mp mods`, oyuncular hazır olunca veya 120 sn sonra `!mp start`; skor ScoreV2, 2v2'de takım toplamı
- İki taraf da 3–3 olursa **TB** oynanır
- Oyuncu lobiden çıkarsa 3 dk dönmesi beklenir; dönmezse hükmen kaybeder

## Görevler (TODO)

### Ban/pick ve maç
- [ ] `services/rankedMatch.js` (saf durum makinesi): `havuz → roll → ban → pick → oynanıyor → (tb) → bitti`; geçersiz komut/sıra dışı oyuncu reddi + kapsamlı testler (tam BO7, TB, zaman aşımı, hükmen)
- [ ] Lobi komutları: `ban NM2`, `pick HD1` (büyük/küçük harf duyarsız); banlı/oynanmış harita tekrar seçilemez
- [ ] Map bitince skorları oku, kazananı belirle, skor tablosunu lobiye ve Discord'a yaz
- [ ] Maç bitince: `ranked_matches` sonucu + iki modun ELO'su + `rating_history` + `audit_log` tek transaction; Discord'da "+16 → 1016" sonucu; `!mp close`
- [ ] `!mp abort` / bot yeniden başlatma: yarım kalan maç `iptal`, ELO değişmez, oyunculara Discord'dan bildirilir
- [ ] Yedek yol (`/mac sonuc`) ile otomatik sonucun çakışmaması (aynı maça iki sonuç yazılamaz)

### Yetki, hata yönetimi, testler
- [ ] Yetki matrisini (`docs/yetki-matrisi.md`) koddaki her komut ve lobi komutuyla karşılaştır; organizatör rolsüz yeni modele göre güncelle
- [ ] Komut başına bekleme süresi (cooldown): `/eslestir`, `/sonuc bildir`, `/havuz ekle`
- [ ] `process.on('unhandledRejection')` / `uncaughtException` yakalama; IRC hataları botu düşürmez
- [ ] Entegrasyon testi: sahte lobiyle iki oyuncunun kuyruktan maç sonuna (ELO dahil) tam akışı
- [ ] Elle test listesi `docs/test-senaryolari.md` — proje önerisi §10'daki 10 başarı ölçütü + bir gerçek 1v1 maç
- [ ] `npm audit` ile bağımlılık taraması

## 4 İlke Kontrolü

- **Güvenlik:** Lobide yalnızca sırası gelen kaptanın komutu işlenir; skorlar yalnızca BanchoBot'un mesajından okunur (oyuncunun yazdığı skor dikkate alınmaz); sonuç ve ELO kaydı tek transaction ve denetim kaydında.
- **Performans:** Durum makinesi saf, her olay O(1); veritabanına yalnızca maç sonunda yazılır; testler 30 sn içinde biter.
- **UX:** Her adımda lobide sırası gelen kişiye ne yazacağı söylenir ("NM1–NM4, HD1–HD2 … arasından seç"); Discord'daki maç mesajı canlı güncellenir.
- **Arayüz Tasarımı:** Maç embed'inde banlar 🚫, seçimler ve skorlar hizalı tablo, kazanan taraf yeşil; tüm hata mesajları aynı kırmızı şablonda.

## Kabul Kriterleri

- [ ] Gerçek bir 1v1 maç lobide baştan sona oynanıp ELO güncelleniyor (elle test)
- [ ] Yetkisiz kullanıcılar yönetim işlemlerini yapamıyor *(başarı ölçütü)*
- [ ] Hatalı girişlerde bot çökmeden anlaşılır uyarı veriyor *(başarı ölçütü)*
- [ ] `npm test` ve `npm run lint` temiz, `npm audit`'te yüksek seviye açık yok
