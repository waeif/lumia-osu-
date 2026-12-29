# Faz 5 — Turnuva Modülü ✅


GEÇİCİ OLARAK KAPALI 







**Hedef:** Organizatörün turnuva oluşturup kayıt alabildiği, oyuncuların katılıp ayrılabildiği ve turnuvanın başlatılabildiği modül.
**Ön koşullar:** Faz 4.

## Görevler (TODO)

- [x] `/ayarlar organizator-rolu <rol>`: yalnızca "Sunucuyu Yönet" iznine sahip kullanıcı *(Faz 6'da kaldırıldı: organizatör rolü yok, turnuvayı açan kişi yönetir)*
- [x] `/turnuva olustur`: modal form (ad, açıklama, katılımcı sınırı); durum `kayit_acik`
- [x] Turnuva duyuru embed'i + **Katıl / Ayrıl** butonları
- [x] `/turnuva katil` ve buton: yalnızca bağlı osu! hesabı olanlar; sınır doluysa reddet
- [x] `/turnuva ayril` ve buton: yalnızca `kayit_acik` durumunda
- [x] `/turnuva katilimcilar`: sayfalı liste (ELO sırasıyla)
- [x] `/turnuva bilgi`: durum, katılımcı sayısı, oluşturan
- [x] `/turnuva kayit-kapat`: durum `kayit_kapali`, butonlar devre dışı
- [x] `/turnuva baslat`: en az 2 katılımcı kontrolü → Faz 6'daki eşleşme üretimini çağırır, durum `devam_ediyor`
- [x] `/turnuva iptal`: onay butonu ile, sebep zorunlu
- [x] Turnuva adı için otomatik tamamlama (autocomplete) — yalnızca o sunucunun turnuvaları
- [x] Tüm durum değişiklikleri `audit_log`'a yazılır
- [x] Durum geçişleri için birim testleri (izinsiz geçişler reddediliyor mu?)

## 4 İlke Kontrolü

- **Güvenlik:** Oluşturma/kapatma/başlatma/iptal yalnızca organizatör rolünde, kontrol her komutun başında sunucu tarafında; bir sunucunun turnuvasına başka sunucudan erişilemiyor; turnuva adı/açıklaması uzunluk sınırlı ve `@everyone` gibi bahsetmeler etkisiz (`allowedMentions`).
- **Performans:** Aynı butona art arda basılınca tek işlem yapılıyor (yarış durumu önleme, transaction); katılımcı listesi sayfalı.
- **UX:** Katıl/Ayrıl tek tıkla; hata ve onay mesajları yalnızca ilgili kişiye görünür (ephemeral); duyuru mesajındaki katılımcı sayısı canlı güncelleniyor.
- **Arayüz Tasarımı:** Turnuva embed'inde durum rozeti (🟢 Kayıt açık / 🟡 Kapalı / 🔵 Devam ediyor / ⚪ Tamamlandı), dolu kontenjanda buton devre dışı.

## Kabul Kriterleri

- [x] Yetkili kullanıcı turnuva oluşturabiliyor *(başarı ölçütü)* — testte ✅ (`commands/turnuva`, `tournamentService`); Discord denemesi `docs/test-senaryolari.md`
- [x] Oyuncular turnuvaya katılabiliyor *(başarı ölçütü)* — testte ✅ (`tournamentJoin`)
- [x] Yetkisiz kullanıcı `/turnuva baslat` kullanamıyor *(başarı ölçütü)* — testte ✅ (`tournamentLifecycle`)
