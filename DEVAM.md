# DEVAM — Kaldığımız Yer

**Tarih:** 16.12.2026 · **Faz 4 (osu! API ve hesap bağlama)** 🔄 · Dal: `claude/fervent-wright-s37wri`

## Tamamlananlar (Faz 4)
- `OSU_CLIENT_ID` / `OSU_CLIENT_SECRET` artık zorunlu; eksikse bot açılmadan anlaşılır hata verir
- `src/services/osuApi.js`: `createOsuApi({ clientId, clientSecret })` → `getUser(adVeyaId, { fresh })`
  - token bellekte, süresi dolmadan 60 sn önce yenilenir; eşzamanlı istekler tek token isteğini paylaşır
  - 5 sn zaman aşımı; `OsuApiError.kind`: `not_found` / `rate_limited` (Retry-After boyunca API'ye gidilmez) / `unavailable` / `auth`
  - profil 5 dk önbellekte (ad büyük/küçük harf duyarsız + ID); doğrulamada `fresh: true` kullanılmalı
- 25 yeni test (sahte fetch), toplam 181 test geçiyor

## Yarım kalanlar
- Öğrenci: osu.ppy.sh → Ayarlar → OAuth uygulaması oluştur, değerleri `.env`'e yaz (faz-4 ilk madde)
- Öğrenci: gerçek API ile bir kez dene — `location` alanı client credentials ile geliyor mu (tasarim-kararlari §1 riski)

## Sıradaki adım
- `/hesap bagla` + `/hesap dogrula` (plan onayı bekleniyor), sonra `/hesap kaldir`, `/profil`
