# Faz 03 — Hesap bağlama

- **Amaç:** Discord kullanıcısı, osu! profiline yazdığı kodla hesabını kanıtlar. Bağlı profil kartı görünür.
- **Bağımlılık:** Faz 02 (`src/db.js`, `src/audit.js`).
- **Bu fazda yok:** Turnuva, eşleşme, puan, OAuth yetkilendirme kodu, geri çağırma URL’si, web sayfası.
- **Bitti sayılma:** Kod üret, osu! `interests` alanına yaz, `/kayit onayla` hesabı bağlar. Yanlış kod bağlamaz. Başka bir Discord kullanıcısı aynı osu! kimliğini alamaz. `/profil` bağlı kartı gösterir. Bot yeniden açılınca bağ durur.

## Hazır yüzey

Yeniden tanımlama. Eksikse bu adlarla ekle.

- `src/config.js` faz 01 alanlarına `OSU_CLIENT_ID` ve `OSU_CLIENT_SECRET` ekler. İkisi de zorunlu, değer loglanmaz.
- `src/ui/embed.js` bilgi ve hata kartı basar. Renk seçme.
- `src/audit.js` `yaz(...)`.

## osu! istemcisi

- [ ] `src/osu/client.js`. Taban: `https://osu.ppy.sh`.
- [ ] Jeton: `POST /oauth/token`, gövde `application/x-www-form-urlencoded`, `grant_type=client_credentials`, `scope=public`.
- [ ] Jeton bellekte. Süre dolmadan 60 sn önce yenile. Diske ve günlüğe yazma.
- [ ] `GET /api/v2/users/{user}` ve `Accept: application/json`. 404 Türkçe “oyuncu yok”. Diğer 4xx/5xx ham gövdeyi kullanıcıya basmaz.
- [ ] Zaman aşımı 5 sn. Önce `deferReply({ ephemeral: true })`, sonra düzenle.
- [ ] Dakikada 60 isteğin altında kal: süreç içi sayaç, taşmada kullanıcıya “biraz sonra”. Doğrulama anı önbellekten okunmaz.
- [ ] Profil gösterimi için 10 dk bellek önbelleği (kimlik, kullanıcı adı, ülke, küresel sıra, pp). Doğrulama bu önbelleği kullanmaz.

## Tablo

- [ ] `002_players.sql`: `players(discord_id TEXT PRIMARY KEY, osu_id TEXT NOT NULL UNIQUE, osu_username TEXT NOT NULL, linked_at TEXT NOT NULL)`.
- [ ] `link_codes(discord_id TEXT PRIMARY KEY, osu_user TEXT NOT NULL, code TEXT NOT NULL, expires_at TEXT NOT NULL)`.
- [ ] Kod 10 dk, tek kullanımlık, `crypto.randomBytes` ile üretilir. Tahmin edilebilir sayaç yok.

## Komutlar

- [ ] `/kayit baslat kullanici:` osu! kullanıcı adı veya kimliği. Kart: “interests alanına `lumia-KOD` yaz, sonra `/kayit onayla`”.
- [ ] `/kayit onayla` canlı kullanıcıyı okur, `interests` içinde kodu arar. Varsa `players` satırı yazar, kodu siler, denetim `hesap.baglandi`.
- [ ] Kod yok, süre dolmuş veya osu! kimliği başka Discord’a bağlıysa bağlama. Denetim `hesap.red`.
- [ ] `/profil` bağlıysa kart: kullanıcı adı, osu! kimliği, ülke, sıra, pp. Bağlı değilse nasıl bağlanacağı.
- [ ] zod: boş kullanıcı adı reddedilir.

## Demo

- [ ] Kendi osu! hesabınla bağla, botu yeniden başlat, `/profil` aynı kimliği gösterir.
- [ ] Başka hesabın interests’inde kod yokken onay reddedilir.
