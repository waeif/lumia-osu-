# Faz 4 — osu! API v2 Entegrasyonu ve Hesap Bağlama 🔄

**Hedef:** Oyuncunun osu! hesabını **sahipliğini doğrulayarak** Discord hesabına bağlaması ve profilini görüntüleyebilmesi.
**Ön koşullar:** Faz 3.

## Görevler (TODO)

- [ ] osu! web sitesinde OAuth uygulaması oluştur, `OSU_CLIENT_ID` / `OSU_CLIENT_SECRET` al
- [x] `services/osuApi.js`: client credentials ile token al, süresi dolmadan yenile (bellekte önbellek)
- [x] `getUser(kullaniciAdiVeyaId)`: `GET /users/{user}/osu` — rank, pp, ülke, avatar
- [x] İstek zaman aşımı (5 sn) ve 429 (hız sınırı) / 404 / 5xx durumlarının ayrı ayrı ele alınması
- [x] Profil yanıtlarını kısa süre önbellekte tut (ör. 5 dk)
- [x] `/hesap bagla <osu_kullanici_adi>`: rastgele doğrulama kodu üret, 10 dk geçerli
- [x] `/hesap dogrula`: osu! profilinde kod var mı kontrol et → varsa `players` tablosuna kaydet
- [x] Aynı osu! hesabı başka bir Discord kullanıcısına bağlıysa reddet
- [x] `/hesap kaldir`: onay butonu ile bağlantıyı kaldır (devam eden turnuva varsa engelle)
- [ ] `/profil [kullanici]`: osu! bilgileri + bot içi ELO + kazanma/kaybetme sayısı
- [x] osu! API servisi için testler (sahte/mock yanıtlarla)

## 4 İlke Kontrolü

- **Güvenlik:** `OSU_CLIENT_SECRET` ve token asla loglanmıyor veya mesajda gösterilmiyor; sahiplik doğrulaması olmadan hesap bağlanmıyor; kullanıcı girdisi (kullanıcı adı) uzunluk ve karakter kontrolünden geçiyor.
- **Performans:** Token her istekte değil yalnızca süresi dolunca alınıyor; profil önbelleği gereksiz API çağrısını önlüyor; osu! API hız sınırına uyuluyor.
- **UX:** Doğrulama adımları embed içinde numaralı ve net; kod süresi dolarsa ne yapılacağı söyleniyor; osu! API kapalıysa "osu! şu an yanıt vermiyor, birazdan dene" mesajı.
- **Arayüz Tasarımı:** Profil embed'inde osu! avatarı küçük resim olarak, ülke bayrağı, rank ve ELO düzenli alanlarda.

## Kabul Kriterleri

- [ ] Bir oyuncu osu! hesabını başarıyla bağlayabiliyor *(başarı ölçütü)*
- [ ] Başkasının osu! hesabı, profiline kod yazılmadan bağlanamıyor
- [ ] Var olmayan kullanıcı adında bot çökmeden uyarı veriyor
