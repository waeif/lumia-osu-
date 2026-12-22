# Faz 5 — Turnuva Modülü ⬜


GEÇİCİ OLARAK KAPALI 







**Hedef:** Organizatörün turnuva oluşturup kayıt alabildiği, oyuncuların katılıp ayrılabildiği ve turnuvanın başlatılabildiği modül.
**Ön koşullar:** Faz 4.

## Görevler (TODO)

- [ ] `/ayarlar organizator-rolu <rol>`: yalnızca "Sunucuyu Yönet" iznine sahip kullanıcı
- [ ] `/turnuva olustur`: modal form (ad, açıklama, katılımcı sınırı); durum `kayit_acik`
- [ ] Turnuva duyuru embed'i + **Katıl / Ayrıl** butonları
- [ ] `/turnuva katil` ve buton: yalnızca bağlı osu! hesabı olanlar; sınır doluysa reddet
- [ ] `/turnuva ayril` ve buton: yalnızca `kayit_acik` durumunda
- [ ] `/turnuva katilimcilar`: sayfalı liste (ELO sırasıyla)
- [ ] `/turnuva bilgi`: durum, katılımcı sayısı, oluşturan
- [ ] `/turnuva kayit-kapat`: durum `kayit_kapali`, butonlar devre dışı
- [ ] `/turnuva baslat`: en az 2 katılımcı kontrolü → Faz 6'daki eşleşme üretimini çağırır, durum `devam_ediyor`
- [ ] `/turnuva iptal`: onay butonu ile, sebep zorunlu
- [ ] Turnuva adı için otomatik tamamlama (autocomplete) — yalnızca o sunucunun turnuvaları
- [ ] Tüm durum değişiklikleri `audit_log`'a yazılır
- [ ] Durum geçişleri için birim testleri (izinsiz geçişler reddediliyor mu?)

## 4 İlke Kontrolü

- **Güvenlik:** Oluşturma/kapatma/başlatma/iptal yalnızca organizatör rolünde, kontrol her komutun başında sunucu tarafında; bir sunucunun turnuvasına başka sunucudan erişilemiyor; turnuva adı/açıklaması uzunluk sınırlı ve `@everyone` gibi bahsetmeler etkisiz (`allowedMentions`).
- **Performans:** Aynı butona art arda basılınca tek işlem yapılıyor (yarış durumu önleme, transaction); katılımcı listesi sayfalı.
- **UX:** Katıl/Ayrıl tek tıkla; hata ve onay mesajları yalnızca ilgili kişiye görünür (ephemeral); duyuru mesajındaki katılımcı sayısı canlı güncelleniyor.
- **Arayüz Tasarımı:** Turnuva embed'inde durum rozeti (🟢 Kayıt açık / 🟡 Kapalı / 🔵 Devam ediyor / ⚪ Tamamlandı), dolu kontenjanda buton devre dışı.

## Kabul Kriterleri

- [ ] Yetkili kullanıcı turnuva oluşturabiliyor *(başarı ölçütü)*
- [ ] Oyuncular turnuvaya katılabiliyor *(başarı ölçütü)*
- [ ] Yetkisiz kullanıcı `/turnuva baslat` kullanamıyor *(başarı ölçütü)*
