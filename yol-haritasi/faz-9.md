# Faz 9 — Ban/Pick, Maç Sonucu ve Sağlamlaştırma ✅ (kod ve testler tamam; son değişikliklerin gerçek lobide denemesi bekleniyor)

**Hedef:** Lobide ban/pick sırasını yönetmek, skorları osu!'dan otomatik okuyup maçı BO kuralıyla bitirmek, sonucu ELO'ya yansıtmak; ardından yetki, hata yönetimi ve testleri tamamlamak.
**Ön koşullar:** Faz 8.

> Eski Faz 8'in (yetkilendirme, hata yönetimi, testler) kalan maddeleri bu fazın ikinci yarısına taşındı; temel kuralları Faz 2–5'te zaten uygulandı. Eski Faz 9'daki istatistik komutları "Zaman Kalırsa" listesine alındı.

## Maç Kuralları

- Format: 1v1 ve 2v2 **BO7** (4 kazanan); her iki taraf 1 ban; seçimler sırayla, ilk seçim roll'u kazananda
- Seçim/ban süresi **90 sn**; süre dolarsa ban atlanır, seçimde kalan haritalardan rastgele biri oynatılır
- Her harita: `!mp map`, `!mp mods`, oyuncular hazır olunca veya 120 sn sonra `!mp start`; skor ScoreV2, 2v2'de takım toplamı
- İki taraf da 3–3 olursa **TB** oynanır
- Roll'u Lumia iki taraf adına atar
- Map oynanırken lobiden çıkan hemen hükmen kaybeder
- Map aralarında oyuncu lobiden çıkarsa 3 dk dönmesi beklenir; dönmezse hükmen kaybeder. Her çıkışta lobiye uyarı yazılır

## Görevler (TODO)

### Ban/pick ve maç
- [x] Saf durum makinesi `havuz → roll → ban → pick → oynanıyor → (tb) → bitti`; geçersiz komut/sıra dışı oyuncu reddi + kapsamlı testler (tam BO7, TB, zaman aşımı, hükmen) — ayrı dosya yerine `services/lobbyMachine.js` genişletildi, kurallar `services/draftRules.js`
- [x] Lobi komutları: ban/pick sırasında yalnızca map kodu, ör. `NM2` (büyük/küçük harf duyarsız); banlı/oynanmış harita tekrar seçilemez (havuz biterse oynanmışlar tekrar seçilebilir; TB dışı 8 mapten azsa ban yok)
- [x] Map bitince skorları oku, kazananı belirle, skor tablosunu lobiye (`a (1) - b (0)`) ve Discord'a yaz; berabere/durdurulan map tekrar oynanır; her mapte NF (FM/TB: Freemod)
- [x] Maç bitince: `ranked_matches` sonucu + ELO + `rating_history` + `audit_log` tek transaction; Discord'da "+16 → 1466" sonucu; `!mp close`
- [x] `!mp abort` → map tekrar oynanır; bot yeniden başlatma / bağlantı kopması / lobi kapanması: yarım kalan maç `iptal`, ELO değişmez, Discord'a bildirilir
- [x] Yedek yol kaldırıldı (öğrenci kararı, 29.12.2026): `/mac sonuc` yok, sonuç yalnızca lobiden; osu! bağlantısı veya havuz yoksa `/eslestir` maç kurmaz

### Oyun testi sonrası değişiklikler (29.12.2026)
- [x] Havuz listesi alt alta (ban/pick seçenekleri tek mesajda); otomatik roll; `ban`/`pick` yazmadan map kodu
- [x] Lobiden her çıkışta (katılma aşaması ve ikinci çıkan dahil) hükmen uyarısı; her oyuncunun süresi ayrı
- [x] ELO: K = 40 herkes için; eşit puanda ±20, fark büyüdükçe favori az kazanır
- [x] `/yardim` eklendi, `/ping` kaldırıldı
- [ ] Değişikliklerin gerçek lobide denenmesi

### Yetki, hata yönetimi, testler
- [x] Yetki matrisi koddaki her komut, buton ve otomatik tamamlamayla karşılaştırıldı; kalıcı test: `tests/security/permissions.test.js`. Bulunan eksik düzeltildi: `/havuz` önerileri yetkisiz kişiye havuz adlarını döndürüyordu
- [x] Komut başına bekleme süresi: `lib/cooldown.js`, kişi + komut bazlı, tüm slash komutlarında (süreler `docs/komutlar.md`)
- [x] `unhandledRejection` / `uncaughtException` yakalama (`lib/processGuards.js`): tek hata günlüğe yazılır, 1 dk'da 5 istisnada bot düzgün kapanır ve pm2 yeniden başlatır. IRC ve lobi hataları kendi içinde kalır: yalnızca o maç iptal olur
- [x] Entegrasyon testi: `tests/integration/fullMatch.test.js` — kuyruk → lobi → ban/pick → 3–3 → TB → ELO → komutlar; bot yeniden başlatma
- [x] Elle test listesi `docs/test-senaryolari.md` — proje önerisi §10'daki 10 başarı ölçütü + bir gerçek 1v1 maç
- [x] `npm audit` ile bağımlılık taraması: 0 açık (29.12.2026); diğer güvenlik kontrolleri `docs/test-senaryolari.md`

## 4 İlke Kontrolü

- **Güvenlik:** Lobide yalnızca sırası gelen kaptanın komutu işlenir; skorlar yalnızca BanchoBot'un mesajından okunur (oyuncunun yazdığı skor dikkate alınmaz); sonuç ve ELO kaydı tek transaction ve denetim kaydında.
- **Performans:** Durum makinesi saf, her olay O(1); veritabanına yalnızca maç sonunda yazılır; testler 30 sn içinde biter.
- **UX:** Her adımda lobide sırası gelen kişiye ne yazacağı söylenir ("NM1–NM4, HD1–HD2 … arasından seç"); Discord'daki maç mesajı canlı güncellenir.
- **Arayüz Tasarımı:** Maç embed'inde banlar 🚫, seçimler ve skorlar hizalı tablo, kazanan taraf yeşil; tüm hata mesajları aynı kırmızı şablonda.

## Kabul Kriterleri

- [ ] Gerçek bir 1v1 maç lobide baştan sona oynanıp ELO güncelleniyor (elle test)
- [x] Yetkisiz kullanıcılar yönetim işlemlerini yapamıyor *(başarı ölçütü)*
- [x] Hatalı girişlerde bot çökmeden anlaşılır uyarı veriyor *(başarı ölçütü)*
- [x] `npm test` ve `npm run lint` temiz, `npm audit`'te yüksek seviye açık yok
