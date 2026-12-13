# Faz 8 — Yetkilendirme, Hata Yönetimi ve Testler ⬜

**Hedef:** Tüm komutlarda yetki ve girdi kontrollerini tamamlamak, hatalı kullanımları denemek ve uçtan uca test etmek.
**Ön koşullar:** Faz 7.

## Görevler (TODO)

### Yetkilendirme
- [ ] `lib/permissions.js`: `organizatorMu()`, `sunucuYoneticisiMi()`, `macOyuncusuMu()` — tek merkez
- [ ] Faz 1'deki yetki matrisini koddaki her komutla karşılaştır (eksik kontrol kalmasın)
- [ ] Yönetim komutlarında Discord tarafında da `setDefaultMemberPermissions` ile gizleme (ek katman)
- [ ] Komut başına kullanıcı bekleme süresi (cooldown) — spam önleme

### Hata Yönetimi ve Günlük
- [ ] Hata sınıfları: `KullaniciHatasi` (kullanıcıya gösterilir) / beklenmeyen hata (yalnızca log)
- [ ] `process.on('unhandledRejection')` ve `uncaughtException` yakalama
- [ ] `audit_log` kapsamı: turnuva oluşturma/başlatma/iptal, sonuç onay/düzeltme, ayar değişikliği
- [ ] İsteğe bağlı log kanalı: önemli işlemler Discord'daki yönetici kanalına da düşer

### Testler
- [ ] Birim testleri: bracket, elo, permissions, girdi doğrulama (hedef: servislerde %80+ kapsama)
- [ ] Entegrasyon testi: geçici veritabanı ile tam turnuva (8 oyuncu) baştan sona
- [ ] Elle test listesi `docs/test-senaryolari.md` — proje önerisi §10'daki 10 başarı ölçütü tek tek
- [ ] Hatalı kullanım testleri: eksik parametre, çok uzun metin, olmayan turnuva, iki kez katılma, bot yetkisi eksik kanal
- [ ] Yeniden başlatma testi: turnuva ortasında botu kapat-aç, devam edebiliyor mu?
- [ ] `npm audit` ile bağımlılık güvenlik taraması

## 4 İlke Kontrolü

- **Güvenlik:** Her yönetim işlemi iki katmanda (Discord izni + sunucu tarafı rol kontrolü) korunuyor; hata mesajlarında iç bilgi (dosya yolu, SQL, token) yok.
- **Performans:** Cooldown ve tek transaction'lar sayesinde art arda isteklerde tutarlılık; testler 30 sn içinde bitiyor.
- **UX:** Her hata mesajı ne olduğunu ve ne yapılacağını söylüyor (ör. "Önce `/hesap bagla` ile osu! hesabını bağlamalısın").
- **Arayüz Tasarımı:** Tüm hata mesajları aynı kırmızı embed şablonunda, tutarlı dil.

## Kabul Kriterleri

- [ ] Yetkisiz kullanıcılar yönetim işlemlerini yapamıyor *(başarı ölçütü)*
- [ ] Hatalı girişlerde bot çökmeden anlaşılır uyarı veriyor *(başarı ölçütü)*
- [ ] `npm test` ve `npm run lint` temiz, `npm audit`'te yüksek seviye açık yok
