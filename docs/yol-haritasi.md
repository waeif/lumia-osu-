# Lumia yol haritası

osu! toplulukları için Discord turnuva botu. Teslim bir web sitesi değildir: komut, buton ve kalıcı veri. Değerlendirme, sabit sürümler ve fazlar bu dosyadadır.

Faz 01–08 öğretmen teslimidir. Faz 07 sade kalır: sabit K, tek mod, sezon yok. Süre daralırsa önce faz 07 inceltilir. Faz 09 teslim ölçütü değildir.

## İçindekiler

- [İlkeler](#ilkeler)
- [Değerlendirme](#değerlendirme)
- [Teknolojiler](#teknolojiler)
- [Faz 01 — İskelet](#faz-01--iskelet)
- [Faz 02 — Veritabanı](#faz-02--veritabanı)
- [Faz 03 — Hesap bağlama](#faz-03--hesap-bağlama)
- [Faz 04 — Turnuva kaydı](#faz-04--turnuva-kaydı)
- [Faz 05 — Tek eleme](#faz-05--tek-eleme)
- [Faz 06 — Maç sonucu](#faz-06--maç-sonucu)
- [Faz 07 — Puan](#faz-07--puan)
- [Faz 08 — Teslim](#faz-08--teslim)
- [Faz 09 — Sonra](#faz-09--sonra)

| Faz | Başlık | Amaç | Bağımlılık |
| --- | --- | --- | --- |
| 01 | İskelet | Bot bir sunucuda açılır, gizli sızmaz, yetkisiz komut reddedilir | yok |
| 02 | Veritabanı | Veri yeniden başlatınca durur, yazma denetlenir | 01 |
| 03 | Hesap | Oyuncu osu! hesabını doğrular ve profilini görür | 02 |
| 04 | Turnuva | Yetkili turnuva açar, kayıtlı oyuncu katılır veya ayrılır | 03 |
| 05 | Eleme | Tek eleme ağacı ve bye doğru kurulur | 04 |
| 06 | Sonuç | Onaylı sonuç kaydolur, kazanan tur atlar | 05 |
| 07 | Puan | Maç, sabit ELO ve sıralamayı günceller | 06 |
| 08 | Teslim | Test, kurulum yazısı ve canlı sunucu senaryosu biter | 01–07 |
| 09 | Sonra | Teslim dışı ekler | 08 |

Bir fazın kabul maddesi sağlanmadan sonrakine geçilmez. Model çıktısı o kabulü geçmeden birleşmez. Kararı öğrenci verir.

## İlkeler

Dikkat sırası: güvenlik, hız, deneyim, Discord arayüzü.

1. **Güvenlik.** Gizli bilgi repoda durmaz. Yönetim komutu varsayılan kapalıdır. Girdi şemadan geçer. SQL parametrelidir. Discord ve osu! kimlikleri metin saklanır. Önemli işlem denetim günlüğüne yazılır.
2. **Hız.** Discord üç saniyede yanıt bekler; uzun işten önce `deferReply`. osu! çağrısı kısa süre önbellekte kalır ve dakikada 60 isteğin altında tutulur. SQLite tek bağlantı, WAL ve indeks kullanır. Komutlar tek sunucuya kaydolur.
3. **Deneyim.** Ekran metni Türkçedir. Komut adları ASCII'dir (`kayit`, `turnuva`). Hata, sonraki adımı söyler ve yalnızca çağırana görünür. Geri alınamaz işlem onay ister.
4. **Discord arayüzü.** Renk, altbilgi ve buton sırası `src/ui/embed.js` içindedir (faz 01). Yeni ekran o yardımcıyı çağırır. Bu teslimde web arayüzü yoktur.

## Değerlendirme

Öneri, yıl sonu teslimi için doğru iskelete sahip. Aynı metindeki “zaman kalırsa” listesi ve README’deki “platform” sözü, tek dönemlik bir bottan geniş.

### Güçlü yanlar

- Teslim ürünü Discord botu. Web paneli bilerek yok. Bu, dönem işini çalışır bir dikey dilime indirir.
- Başarı ölçütü sahne sahne yazılmış: bağlan, hesap bağla, yeniden başlat, turnuva aç, katıl, eşleş, sonuç yaz, puan güncelle, yetkisizi reddet, hatalı girişte çökme.
- Kalıcılık, ortam değişkeni ve yetki, özellik listesinin yanında duruyor. Güvenlik sona bırakılmamış.
- İlk format tek eleme. Çift eleme, takım ve mappool “zaman kalırsa” kutusunda.
- Model kullanımı sınırlı: önerilen kod incelenir, öğrenci karar verir.

### Teslim için büyük kalanlar

Bunlar öneride geçiyor; hepsini aynı dönemde bitirmek çekirdeği zayıflatır.

- Birden fazla turnuva formatı, takım turnuvası, mappool, performansa göre seri başı, ayrıntılı istatistik.
- İtirazın bilet sistemi gibi büyümesi. Teslimde organizatör düzeltmesi ve denetim satırı yeter.
- osu! OAuth yetkilendirme kodu. Geri çağırma adresi küçük bir web sunucusu ister. Öneri web istemiyor.
- Çoklu sunucu ürünü. Öneri “bir sunucu” diye de konuşuyor. Teslim tek `DISCORD_GUILD_ID`.
- Barındırma maliyetinin ayrıca araştırılması. Sunumda açık bir süreç yeter.

### Kesim ve faz karşılığı

| Öneri maddesi | Karar | Faz |
| --- | --- | --- |
| Bot, gizliler, hata, yetki kapısı | Teslim | 01 |
| SQLite kalıcılık, denetim günlüğü | Teslim | 02 |
| osu! hesabı ve profil | Teslim. Doğrulama, profil metnindeki kod ile. OAuth kod akışı yok | 03 |
| Turnuva, katıl, ayrıl, kapasite, durum | Teslim | 04 |
| Tek eleme, bye, ağaç | Teslim | 05 |
| Sonuç, onay, ilerletme, organizatör düzeltmesi | Teslim. İnce model | 06 |
| ELO ve sıralama | Teslim, sade: K=32, başlangıç 1000, tek mod | 07 |
| Test, README, canlı sunucu | Teslim | 08 |
| Çift eleme, takım, mappool, PP seri başı, uzun istatistik, çoklu sunucu, OAuth, web | Teslim dışı | 09 |

Onaylı çekirdek liste ELO’yu içerir. Faz 07 atlanmaz; inceltilir. Süre koparsa faz 09’a girilmez, faz 07 formülde kalır (sezon, çürüme, mod başına puan yok).

### Riskler

- Etkileşim üç saniyede onay ister. osu! çağrısı bunu aşar. Faz 01 ve 03 `deferReply` ile kapanır.
- osu! belgesi dakikada 60 istek der. Aşım anahtarı iptal ettirebilir. Önbellek ve tek uç istemci şart.
- Kullanıcı adı yazmak hesap sahipliğini kanıtlamaz. Faz 03 doğrulamayı atlanırsa başkasının hesabı bağlanır.
- `better-sqlite3` yerel eklentidir. Kurulum takılırsa faz 02’de durup çöz. Node 26’daki `node:sqlite` henüz kararlı değil (Stability 1.2).
- JS sayı tipi kar tanesi kimliği bozar. Kimlikler `TEXT`.
- Tek elemede 3 ve 5 kişilik bye hataları sessizce yanlış şampiyon üretir. Faz 05 testi bunu kilitler.
- Eşzamanlı tıklama çift kayıt veya çift tur atlatır. Yazmalar işlem (transaction) içinde.
- Sunum günü token ve osu! uygulaması yoksa senaryo koşmaz. Faz 08’den önce anahtarlar hazır olur.

### Bu depo

Uygulama kodu henüz yok. `README.md` ve Node `.gitignore` var. Yığın, onaylı önerideki JavaScript, Node.js, discord.js, osu! API v2 ve SQLite çizgisinde sabitlendi.

## Teknolojiler

Sürümler 8 Aralık 2026 (İstanbul) tarihli kararlı yayınlardır.

`package.json` içinde şapka (`^`) yok. Çalışma zamanı pini Node.js `26.14.0`. Güvenlik yaması için `engines` aralığı `>=26.14.0 <27` kalır. Node 27 alfa kullanılmaz.

### Sabitlenen yığın

| Parça | Sürüm | Ne işe yarar |
| --- | --- | --- |
| Node.js | 26.14.0 LTS “Lithium” | Aktif LTS (28 Ekim 2026 – 20 Ekim 2027). Beraberindeki npm `11.21.3`. Yamalı çalışma zamanı, yerleşik `fetch` ve `node:test`. |
| JavaScript, ESM | `"type": "module"` | Onaylı öneri JavaScript. Ayrı derleyici yok. |
| discord.js | 14.28.1 | Kararlı son sürüm (6 Aralık 2026, 03:10 TR). Slash komut, buton, embed. Sürüm 15 hâlâ `dev` etiketinde. |
| osu! API v2 | resmi HTTP, kütüphane yok | `POST https://osu.ppy.sh/oauth/token` (`client_credentials`, `scope=public`), sonra `GET /api/v2/users/{user}`. Belge limiti: dakikada 60 istek. |
| better-sqlite3 | 13.2.0 | Hazırlanmış ifade, senkron API, WAL. Tek dosya veritabanı. |
| zod | 4.6.7 | Ortam değişkeni ve komut girdisi şeması. Hatalı girdi süreci düşürmez. |
| dotenv | 18.0.10 | Yalnızca yerel `.env`. Repoya girmez. |
| pino | 10.4.0 | JSON günlük. `token`, `authorization`, `client_secret`, `access_token` redact. |
| eslint | 10.16.0 | Düz config. |
| @eslint/js | 10.0.1 | `recommended` kural seti. npm’de bu paket için güncel kararlı sürüm budur. |
| node:test | Node 26.14.0 ile gelir | Ayrı test koşucusu yok. |

### Seçim gerekçesi

- **Node 26.14.0.** Bakımda olan 24.23.0 ve 22.23.5 yerine aktif LTS. `better-sqlite3@13.2.0` Node `>=22` ister; ESLint 10 Node `>=24` ister. 26 üçünü de karşılar.
- **discord.js 14.28.1.** Buton ve embed, web arayüzü olmadan teslim deneyimini taşır. Ayrı `discord-api-types` bağımlılığı eklenmez; kütüphane kendi aralığını (`^0.38.50`) çözer.
- **İnce osu! istemcisi.** Üçüncü parti osu paketinin bakımı ve tedarik zinciri teslim riskidir. `fetch` ile iki uç yeter. Jeton bellekte durur, günlüğe yazılmaz, süresi dolmadan yenilenir (`expires_in`, belge örneğinde 86400 sn).
- **better-sqlite3 13.2.0.** Node 26.14.0 belgesinde `node:sqlite` Stability 1.2 (release candidate). Kararlı rozet Node 27 alfadadır. Teslim kararlı sürücü kullanır. Hazırlanmış ifade enjeksiyonu keser; senkron API tek bağlantıda yarışmayı azaltır.
- **zod 4.6.7.** Yetkisiz veya eksik girdi komut gövdesine girmeden döner. Kullanıcıya kısa Türkçe hata kalır.
- **pino redact.** Token sızıntısı bir log satırında biter. Dosya günlüğü repoya girmez (`.gitignore` zaten `*.log`).
- **node:test.** Vitest, Vite akran bağımlılığı getirir. Botun tarayıcısı yok. Daha küçük ağaç, daha az tedarik yüzeyi.

### Kurulacak `package.json` özeti

```json
{
  "type": "module",
  "engines": { "node": ">=26.14.0 <27" },
  "dependencies": {
    "better-sqlite3": "13.2.0",
    "discord.js": "14.28.1",
    "dotenv": "18.0.10",
    "pino": "10.4.0",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "@eslint/js": "10.0.1",
    "eslint": "10.16.0"
  }
}
```

Komut: `npm install` (npm 11.21.3). Kilit dosyası commitlenir.

### Bu teslimin dışında

- TypeScript, tsx, ayrı bir tip derleyicisi.
- React, Next, web paneli, OAuth geri çağırma sunucusu.
- Prisma, Drizzle ve başka bir ORM. SQL bu belgede görünür kalır.
- PostgreSQL, Redis, kuyruk.
- discord.js 15, `node:sqlite`, osu! API v1.
- Vitest, Jest.
- Docker veya Kubernetes zorunluluğu. Sürekli çalışma notu faz 08’dedir.
- Çoklu dil çerçevesi.

### Sürümlerin bakıldığı yer

- Node 26.14.0, npm 11.21.3, 30 Kasım 2026: <https://nodejs.org/dist/index.json> ve <https://nodejs.org/en/blog/release/v26.14.0>
- Yayın durumları: <https://nodejs.org/en/about/previous-releases>
- `node:sqlite` Stability 1.2: <https://nodejs.org/docs/v26.14.0/api/sqlite.html>
- Paket `latest` etiketleri, 8 Aralık 2026: npm registry (`discord.js`, `better-sqlite3`, `zod`, `dotenv`, `pino`, `eslint`, `@eslint/js`)
- osu! API v2 ve dakikada 60 istek: <https://osu.ppy.sh/docs/>

## Faz 01 — İskelet

- **Amaç:** Bot tek bir Discord sunucusunda açılır. Gizli sızmaz. Yetkisiz yönetim komutu reddedilir. Hatalı kullanım süreci düşürmez.
- **Bağımlılık:** Yok.
- **Bu fazda yok:** Veritabanı, osu! çağrısı, turnuva, eşleşme, puan, web.
- **Bitti sayılma:** `/ping` yanıt verir. Eksik ortam değişkeninde süreç kod 1 ile çıkar ve token yazdırmaz. Organizatör rolü olmayan `/durum` çağrısı yalnızca çağırana görünür şekilde reddedilir. Günlükte token geçmez. Komutlar tek sunucuya kaydolur.

Sürümler yukarıdaki teknolojiler bölümündedir.

### Proje

- [ ] `package.json` özeti teknolojiler bölümündeki gibi, şapkasız sürümler, `"type": "module"`.
- [ ] `npm install`. `package-lock.json` commitlenir.
- [ ] `eslint.config.js`, `@eslint/js` recommended. `npm run lint` script’i.
- [ ] Klasör: `src/index.js`, `src/config.js`, `src/log.js`, `src/permissions.js`, `src/errors.js`, `src/ui/embed.js`, `src/commands/`.

### Gizliler

- [ ] `.env.example` anahtarları boş değerle: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `ORGANIZER_ROLE_ID`.
- [ ] `.env` commitlenmez. Mevcut `.gitignore` bunu zaten dışlar.
- [ ] `src/config.js` bu dört alanı zod ile okur. Eksik veya boşsa mesaj alan adını söyler, değerini söylemez, `process.exit(1)`.
- [ ] Bot daveti `bot` + `applications.commands`. İstenen yetki: mesaj gönderme, embed, uygulama komutları. Yönetici yetkisi istenmez.

### Günlük ve süreç

- [ ] pino. Redact: `token`, `authorization`, `client_secret`, `access_token`.
- [ ] `unhandledRejection` ve `uncaughtException` loglanır; token redact’ten geçer.
- [ ] `SIGINT` süreci temiz kapatır.

### Komut kapısı

- [ ] İstemci intent’i yalnızca `Guilds`. Message Content intent’i yok.
- [ ] Slash komutları `applicationGuildCommands` ile `DISCORD_GUILD_ID` üzerine yazılır. Global kayıt yok.
- [ ] `/ping` herkese. Kısa Türkçe yanıt.
- [ ] `/durum` yalnızca `ORGANIZER_ROLE_ID`. Rol yoksa komut çalışmaz.
- [ ] `src/permissions.js` etkileşim üyesinin rolüne bakar. Üye yoksa reddeder.
- [ ] `node --test`: rol var, rol yok, üye yok. Üç durum.

### Hata

- [ ] Komut gövdesi fırlatırsa süreç ayakta kalır.
- [ ] Çağırana görünen Türkçe metin: ne olduğu ve ne yapacağı. Ham yığın izi kullanıcıya gitmez.
- [ ] Bilinmeyen komut aynı kapıdan döner.

### Arayüz sözleşmesi

Bu sözleşmenin tek yeri burasıdır. Sonraki fazlar renk seçmez; `src/ui/embed.js` çağırır.

- [ ] Renkler: bilgi `#5865F2`, başarı `#57F287`, uyarı `#FEE75C`, hata `#ED4245`.
- [ ] Başlık tek satır. Açıklama en fazla 300 karakter. Alan en fazla 6.
- [ ] Altbilgi `Lumia` ve kısa bağlam. Zaman damgası açık.
- [ ] Buton en fazla 4. Sıra: birincil, ikincil, yıkıcı en sonda.
- [ ] Hata ve kişisel sonuç yalnızca çağırana. Sunucuya düşen duyuru kalıcıdır.
- [ ] Üç saniyeyi aşabilecek işte önce `deferReply`, sonra düzenle. Bu fazda dış çağrı yoktur; yardımcı hazır olur.

### Demo

- [ ] Gerçek sunucuda `/ping`.
- [ ] Organizatör olmayan hesapla `/durum` reddi.
- [ ] Boş token ile süreç çıkışı ve temiz log.

## Faz 02 — Veritabanı

- **Amaç:** SQLite dosyası bot yeniden açılınca durur. Yazmalar parametrelidir. Yetki ve önemli işlemler denetim günlüğüne düşer.
- **Bağımlılık:** Faz 01 (`config`, `log`, hata kapısı).
- **Bu fazda yok:** osu! HTTP çağrısı, turnuva komutları, eşleşme, ELO, ORM.
- **Bitti sayılma:** `data/lumia.db` oluşur, yeniden başlatınca denetim satırı durur, `*.db` gitte yoktur, kullanıcı girdisi SQL metnine yapıştırılmaz, yetkisiz `/durum` denemesi denetim satırı yazar.

Sürücü: `better-sqlite3` 13.2.0.

### Bağlantı

- [ ] `src/db.js` tek bağlantı açar: `data/lumia.db`.
- [ ] Açılışta `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`.
- [ ] İkinci bir `new Database` yok. Testler aynı modülü kullanır veya `:memory:` için ayrı fabrika; üretim yolu tektir.
- [ ] `SIGINT` bağlantıyı kapatır (faz 01 kapanışına eklenir).
- [ ] `.gitignore` içine `data/` ve `*.db`.

### Kimlik ve göç

- [ ] Discord ve osu! kimlikleri `TEXT`. Sayı sütunu yok.
- [ ] `migrations/` altında numaralı SQL. `schema_migrations(version TEXT PRIMARY KEY)` uygulananı atlar.
- [ ] `001_audit.sql`: `audit_log(id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_discord_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT)`.
- [ ] `src/audit.js` `yaz(actor, action, target, detail)`. `detail` düz metin veya JSON dizgisi. Sorgu `?` ile bağlı.

### Yazma kuralı

- [ ] Depo fonksiyonları dizi birleştirerek SQL kurmaz.
- [ ] Çok adımlı yazma `db.transaction`.
- [ ] `node --test`: göç iki kez çalışınca hata vermez; satır ekle, bağlantıyı kapat, aç, satır durur.

### Kapıya bağla

- [ ] Faz 01 `/durum` reddi `audit_log` satırı yazar (`action=yetkisiz`).
- [ ] Kullanıcıya gösterilen hata metni değişmez. Günlük ham SQL hatasını kullanıcıya basmaz.

### Hız

- [ ] Denetim okuması için indeks gerekmez; tablo bu fazda küçük.
- [ ] Sonraki fazlar kendi yabancı anahtarlarına indeks ekler. Bu faz genel indeks denemesi yapmaz.

### Demo

- [ ] Botu durdur, `data/lumia.db` duruyor, tekrar aç, yetkisiz deneme sayısı artmış.
- [ ] `git status` veritabanı dosyasını göstermez.

## Faz 03 — Hesap bağlama

- **Amaç:** Discord kullanıcısı, osu! profiline yazdığı kodla hesabını kanıtlar. Bağlı profil kartı görünür.
- **Bağımlılık:** Faz 02 (`src/db.js`, `src/audit.js`).
- **Bu fazda yok:** Turnuva, eşleşme, puan, OAuth yetkilendirme kodu, geri çağırma URL’si, web sayfası.
- **Bitti sayılma:** Kod üret, osu! `interests` alanına yaz, `/kayit onayla` hesabı bağlar. Yanlış kod bağlamaz. Başka bir Discord kullanıcısı aynı osu! kimliğini alamaz. `/profil` bağlı kartı gösterir. Bot yeniden açılınca bağ durur.

### Hazır yüzey

- `src/config.js` faz 01 alanlarına `OSU_CLIENT_ID` ve `OSU_CLIENT_SECRET` ekler. İkisi de zorunlu, değer loglanmaz.
- `src/ui/embed.js` bilgi ve hata kartı basar. Renk seçme.
- `src/audit.js` `yaz(...)`.

### osu! istemcisi

- [ ] `src/osu/client.js`. Taban: `https://osu.ppy.sh`.
- [ ] Jeton: `POST /oauth/token`, gövde `application/x-www-form-urlencoded`, `grant_type=client_credentials`, `scope=public`.
- [ ] Jeton bellekte. Süre dolmadan 60 sn önce yenile. Diske ve günlüğe yazma.
- [ ] `GET /api/v2/users/{user}` ve `Accept: application/json`. 404 Türkçe “oyuncu yok”. Diğer 4xx/5xx ham gövdeyi kullanıcıya basmaz.
- [ ] Zaman aşımı 5 sn. Önce `deferReply({ ephemeral: true })`, sonra düzenle.
- [ ] Dakikada 60 isteğin altında kal: süreç içi sayaç, taşmada kullanıcıya “biraz sonra”. Doğrulama anı önbellekten okunmaz.
- [ ] Profil gösterimi için 10 dk bellek önbelleği (kimlik, kullanıcı adı, ülke, küresel sıra, pp). Doğrulama bu önbelleği kullanmaz.

### Tablo

- [ ] `002_players.sql`: `players(discord_id TEXT PRIMARY KEY, osu_id TEXT NOT NULL UNIQUE, osu_username TEXT NOT NULL, linked_at TEXT NOT NULL)`.
- [ ] `link_codes(discord_id TEXT PRIMARY KEY, osu_user TEXT NOT NULL, code TEXT NOT NULL, expires_at TEXT NOT NULL)`.
- [ ] Kod 10 dk, tek kullanımlık, `crypto.randomBytes` ile üretilir. Tahmin edilebilir sayaç yok.

### Komutlar

- [ ] `/kayit baslat kullanici:` osu! kullanıcı adı veya kimliği. Kart: “interests alanına `lumia-KOD` yaz, sonra `/kayit onayla`”.
- [ ] `/kayit onayla` canlı kullanıcıyı okur, `interests` içinde kodu arar. Varsa `players` satırı yazar, kodu siler, denetim `hesap.baglandi`.
- [ ] Kod yok, süre dolmuş veya osu! kimliği başka Discord’a bağlıysa bağlama. Denetim `hesap.red`.
- [ ] `/profil` bağlıysa kart: kullanıcı adı, osu! kimliği, ülke, sıra, pp. Bağlı değilse nasıl bağlanacağı.
- [ ] zod: boş kullanıcı adı reddedilir.

### Demo

- [ ] Kendi osu! hesabınla bağla, botu yeniden başlat, `/profil` aynı kimliği gösterir.
- [ ] Başka hesabın interests’inde kod yokken onay reddedilir.

## Faz 04 — Turnuva kaydı

- **Amaç:** Organizatör turnuva açar. Bağlı oyuncu katılır veya ayrılır. Kapasite ve kayıt durumu korunur.
- **Bağımlılık:** Faz 03 (`players` dolu).
- **Bu fazda yok:** Eleme ağacı, maç sonucu, ELO, mappool, takım, birden fazla sunucu.
- **Bitti sayılma:** Organizatör olmayan turnuva açamaz. Bağsız oyuncu katılamaz. Kapasite dolunca katılım reddedilir. Aynı oyuncu iki kez yazılmaz. Ayrılınca yer açılır. Kayıt kapanınca katılım durur. Yeniden başlatınca liste durur.

### Hazır yüzey

- Organizatör kontrolü `src/permissions.js`.
- Yazma `db.transaction` ve `?` parametreleri.
- Duyuru kartı `src/ui/embed.js`. Buton sırası faz 01 sözleşmesi: birincil Katıl, ikincil Ayrıl.

### Tablolar

- [ ] `003_tournaments.sql`
  - `tournaments(id INTEGER PRIMARY KEY, guild_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', cap INTEGER NOT NULL, status TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)`
  - `entries(tournament_id INTEGER NOT NULL, discord_id TEXT NOT NULL, joined_at TEXT NOT NULL, PRIMARY KEY(tournament_id, discord_id), FOREIGN KEY(tournament_id) REFERENCES tournaments(id), FOREIGN KEY(discord_id) REFERENCES players(discord_id))`
- [ ] İndeks: `entries(tournament_id)`.
- [ ] `status` yalnızca `kayit_acik`, `kayit_kapali`, `devam`, `tamamlandi`. Başka dizgi yazılmaz. `devam` ve `tamamlandi` bu fazda elle konmaz; sonraki fazlar koyar.
- [ ] `cap` 2 ile 32 arasında, zod.

### Komutlar ve butonlar

- [ ] `/turnuva olustur ad: aciklama: kapasite:` organizatör. Satır `kayit_acik`. Denetim `turnuva.olustu`.
- [ ] Kalıcı duyuru kartı: ad, durum, dolu/kapasite. Butonlar Katıl ve Ayrıl.
- [ ] Katıl: oyuncu `players` içinde, durum `kayit_acik`, sayı `cap` altı, çift kayıt yok. Hepsi tek transaction. Yarışta ikinci tıklama reddedilir.
- [ ] Ayrıl: durum `kayit_acik` ve kayıtlıysa silinir. Değilse kısa hata.
- [ ] `/turnuva liste` katılımcıların osu! kullanıcı adları. 15 kişiden sonra sayfa butonu.
- [ ] `/turnuva kaydi-kapat` organizatör, durum `kayit_kapali`. Sonraki katılım reddedilir. Denetim `turnuva.kayit_kapandi`.
- [ ] Buton `customId` turnuva kimliğini taşır. Başka sunucudan veya eski karttan gelen kimlik yoksa işlem yok.

### Demo

- [ ] İki bağlı oyuncu katılır, biri ayrılır, liste doğrudur.
- [ ] Organizatör olmayan hesap oluşturamaz.
- [ ] Kapasite 2 iken üçüncü oyuncu giremez.

## Faz 05 — Tek eleme

- **Amaç:** Kayıt kapanınca katılımcılardan tek eleme ağacı kurulur. Bye doğru ilerler. Ağaç Discord’da sayfalanır.
- **Bağımlılık:** Faz 04 (`tournaments`, `entries`, durum `kayit_kapali`).
- **Bu fazda yok:** Skor girme, ELO, çift eleme, PP’ye göre seri başı, takım.
- **Bitti sayılma:** 2, 3, 4, 5 ve 8 oyunculuk testler geçer. Bye maçı otomatik biter ve kazananı bir üst tura yazar. İlk gerçek sonuç yazılmadan ağaç bir kez kurulur. `/agac` sayfaları karışmaz.

### Hazır yüzey

- Kayıt durumu faz 04’te. Bu faz `kayit_kapali` ve en az 2 kayıt arar.
- Kart yardımcısı `src/ui/embed.js`. Sayfa butonu ikincil stil.

### Tablo

- [ ] `004_matches.sql`: `matches(id INTEGER PRIMARY KEY, tournament_id INTEGER NOT NULL, round INTEGER NOT NULL, slot INTEGER NOT NULL, player_a TEXT, player_b TEXT, winner_id TEXT, status TEXT NOT NULL, UNIQUE(tournament_id, round, slot), FOREIGN KEY(tournament_id) REFERENCES tournaments(id))`.
- [ ] `status`: `bekliyor`, `bye`, `bitti`.
- [ ] `tournaments.bracket_seed TEXT`. Kurulumda yazılır. Aynı tohum aynı dizilimi verir.

### Üretim

- [ ] `src/bracket.js` saf fonksiyon: oyuncu kimliği listesi ve tohum girer, tur ve slot listesi çıkar. Veritabanı import etmez.
- [ ] Dizilim: tohumla karıştırılmış kayıt sırası. PP sırası yok.
- [ ] Sonraki tur sayısı ikiye yuvarlanır. Eksik yer bye.
- [ ] Bye: tek oyuncu `winner_id` olur, `status=bye`. Rakip beklenmez.
- [ ] İki oyuncu da doluysa `status=bekliyor`, `winner_id` boş.
- [ ] Üst tur slotu, alttaki iki maçın kazananı belli olunca doldurulur. Bu fazda kazanan yalnızca bye’dan gelir. İnsan sonucu faz 06’dadır.
- [ ] `/turnuva baslat` organizatör. Transaction: maçları yaz, durum `devam`, denetim `turnuva.basladi`. Zaten `devam` ise ikinci ağaç yazılmaz.
- [ ] 2’den az kayıtta başlatma reddedilir, durum değişmez.

### Test

- [ ] `node --test` `src/bracket.js`: 2 oyuncu tek maç; 3 oyuncu bir bye; 4 oyuncu bye’sız iki yarı final; 5 ve 8 oyuncu tur sayıları doğru; aynı tohum aynı slot; bye kazananı üst slota yazılmış.

### Gösterim

- [ ] `/agac` o anki turu basar. Bir sayfada en fazla 8 maç. Önceki ve sonraki butonları `round` taşır.
- [ ] Satır: slot, iki osu! adı veya “bye”, durum.
- [ ] Uzun ad kesilir, kimlik alt satırda kalır.

### Demo

- [ ] 3 kayıtlı turnuva başlar. Bye alan oyuncu üst turda görünür. Diğer maç `bekliyor` kalır.

## Faz 06 — Maç sonucu

- **Amaç:** Gerçek maçın kazananı iki tarafın uyuşan bildirimi veya organizatör onayı ile kaydolur. Ağaç bir üst tura geçer. Düzeltme organizatördendir ve iz bırakır.
- **Bağımlılık:** Faz 05 (`matches`, durum `devam`).
- **Bu fazda yok:** ELO hesabı, itiraz bileti, sohbet kanalları, mappool skoru, osu! maçının otomatik okunması.
- **Bitti sayılma:** Katılımcı olmayan sonuç yazamaz. İki taraf aynı kazananı bildirirse maç bir kez biter. Çelişen bildirim organizatör olmadan bitmez. Bye maça sonuç girilmez. Üst tur, her iki alt maç bitince dolar. Organizatör düzeltmesi eski kazananı değiştirir ve denetim yazar. Çift tıklama ikinci kez ilerletmez.

### Hazır yüzey

- Maç satırı faz 05 şeması. Bu faz `reports` tablosunu ekler.
- Puan bu fazda yoktur. Biten maçta çağrılacak yer: `winner_id` dolu ve `status=bitti`. Faz 07 oraya bağlanır; bu faz puan sütunu açmaz.
- Butonlar: birincil onay, yıkıcı “bunu düzelt” yalnızca organizatör kartında.

### Tablo

- [ ] `005_reports.sql`: `reports(match_id INTEGER NOT NULL, reporter_discord_id TEXT NOT NULL, winner_id TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(match_id, reporter_discord_id), FOREIGN KEY(match_id) REFERENCES matches(id))`.
- [ ] İndeks: `reports(match_id)`.

### Bildirim

- [ ] `/sonuc mac: kazanan:` veya maç kartındaki buton.
- [ ] Bildiren, `player_a` / `player_b` discord kimliği veya organizatör rolü. Başkası reddedilir. Denetim `sonuc.red`.
- [ ] Maç `bekliyor` değilse (bye veya bitti) yeni bildirim yok.
- [ ] `kazanan` o maçın iki oyuncusundan biri. Üçüncü isim reddedilir.
- [ ] Aynı kişinin ikinci bildirimi satırı günceller, tur ilerletmez.
- [ ] İki farklı katılımcı aynı `winner_id` yazdıysa transaction içinde maç `bitti` olur.
- [ ] İki bildirim çelişirse maç `bekliyor` kalır. Kart “organizatör onayı gerekli” der.
- [ ] Organizatör tek başına bitirebilir. Denetim `sonuc.onay`.

### İlerletme

- [ ] `src/advance.js` saf fonksiyon: biten maçın kazananını üst slota yazar. Üst slottaki diğer çocuk bitmediyse rakip boş kalır.
- [ ] Her iki çocuk `bitti` veya `bye` ise üst maç `bekliyor` olur.
- [ ] Final `bitti` ise turnuva `tamamlandi`. Denetim `turnuva.bitti`.
- [ ] İşlem yinelenirse `winner_id` aynı kalır, ikinci üst satır açılmaz.
- [ ] `node --test`: uyuşma, çelişki, bye’a yazma reddi, final, çift uygulama.

### Düzeltme

- [ ] `/sonuc duzelt mac: kazanan:` yalnızca organizatör. Maç `bitti` ise `winner_id` değişir.
- [ ] Üst turlarda eski kazananla dolu ve henüz kendi sonucu olmayan slotlar yeni kazanana çekilir. Üst maç çoktan bittiyse düzeltme reddedilir; önce üstten geri alınır (aynı komut, üst maç kimliği).
- [ ] Denetim `sonuc.duzelt` eski ve yeni kazananı yazar.
- [ ] Kullanıcıya görünen metin kısa: kim kazandı, hangi tur.

### Demo

- [ ] İki oyuncu aynı kazananı seçer, üst turda adı görünür.
- [ ] Çelişkide organizatör kararı turu açar.
- [ ] Üçüncü bir kullanıcı butona basınca reddedilir.

## Faz 07 — Puan

- **Amaç:** Biten gerçek maç iki oyuncunun puanını sabit ELO ile günceller. Sıralama Discord’da görünür.
- **Bağımlılık:** Faz 06. Maç `status=bitti` ve `winner_id` dolu olduğunda puan yazılır.
- **Bu fazda yok:** Sezon, puan çürümesi, mod başına puan, PP, takım puanı, başlangıç puanını elle verme komutu.
- **Bitti sayılma:** Eşit oyunda kazanan +16, kaybeden −16 (K=32, yuvarlanmış). Bye puan değiştirmez. Aynı maç ikinci kez puan yazmaz. Düzeltme eski puan olayını geri alır, yenisini yazar. `/siralama` yüksek puanı üstte gösterir. Yeniden başlatınca puan durur.

Teslim sade tutulur. Formülün dışına çıkılmaz.

### Hazır yüzey

- Oyuncu satırı faz 03 `players`. Bu faz sütun ekler.
- Sonuç akışı faz 06’dadır. Bağlantı noktası: maçı `bitti` yapan transaction. Bu faz o transaction’a `applyRating` ekler. Aranacak iz: `matches.status` değerini `bitti` yapan tek fonksiyon.

### Tablo

- [ ] `006_rating.sql`: `players` tablosuna `rating INTEGER NOT NULL DEFAULT 1000`.
- [ ] `rating_events(id INTEGER PRIMARY KEY, match_id INTEGER NOT NULL, discord_id TEXT NOT NULL, before_rating INTEGER NOT NULL, after_rating INTEGER NOT NULL, at TEXT NOT NULL, UNIQUE(match_id, discord_id), FOREIGN KEY(match_id) REFERENCES matches(id))`.
- [ ] İndeks: `players(rating DESC)`.

### Formül

- [ ] `src/rating.js` saf fonksiyon. Veritabanı import etmez.
- [ ] Başlangıç 1000. K=32.
- [ ] Beklenti: `1 / (1 + 10 ** ((rakip - oyuncu) / 400))`.
- [ ] Yeni puan: `eski + K * (sonuc - beklenti)`. Kazanan sonuç 1, kaybeden 0. En yakın tam sayı.
- [ ] `status=bye` veya `winner_id` boşsa fonksiyon çağrılmaz.
- [ ] `node --test`: eşit 1000/1000 sonrası 1016 ve 984; yüksek puanlı kaybedince puan düşer ama 0’ın altına özel kural yok; aynı girdi aynı çıktı.

### Yazma

- [ ] `applyRating` maç transaction’ının içinde. Olay satırı ve `players.rating` birlikte yazılır.
- [ ] `UNIQUE(match_id, discord_id)` ikinci yazmayı engeller.
- [ ] Faz 06 düzeltmesi: o maçın `rating_events` satırları silinir, `players.rating` `before_rating` değerine çekilir, yeni kazanan için `applyRating` tekrar çalışır. Üst maç bitmişse faz 06 zaten düzeltmeyi reddeder; puan da değişmez.
- [ ] Herkese açık puan komutu yoktur. Tek yazan yol sonuç transaction’ıdır.
- [ ] Denetim `puan.guncellendi` maç kimliği ve iki yeni puan.

### Sıralama ve profil

- [ ] `/siralama` ilk 10. Sayfa butonu. Satır: sıra, osu! adı, puan.
- [ ] `/profil` kartına puan eklenir. Son 5 `rating_events` tek alanda, `önce → sonra`.
- [ ] Sıralama sorgusu olay tablosunu baştan toplamaz; `players.rating` okunur.

### Demo

- [ ] Eşit iki oyuncu oynar. Kazanan 1016, kaybeden 984. Bye alan oyuncu 1000 kalır.
- [ ] Organizatör sonucu düzeltince puanlar yeni kazanana geçer, eski fark kaybolur.

## Faz 08 — Teslim

- **Amaç:** Onaylı başarı ölçütleri gerçek sunucuda gösterilir. Kurulum yazısı başka bir makinede botu ayağa kaldırır. Testler tek komutla koşar.
- **Bağımlılık:** Faz 01–06 zorunlu. Faz 07 kodlandıysa o senaryo da koşar.
- **Bu fazda yok:** Yeni komut ailesi, faz 09 özellikleri, web, ücretli barındırma araştırması.
- **Bitti sayılma:** `npm test` ve `npm run lint` temiz. Aşağıdaki canlı liste bir sunucuda işaretli. README kurulum, ortam değişkeni ve komutları anlatır. Repoda `.env` ve `*.db` yoktur.

### Test

- [ ] `package.json`: `"test": "node --test"`.
- [ ] Eksik kalan saf fonksiyon testleri tamamlanır: yetki (faz 01), göç (faz 02), ağaç (faz 05), sonuç (faz 06), puan (faz 07 varsa).
- [ ] Yeni özellik eklenmez. Kırık test, ilgili fazın kabulüne göre düzeltilir.

### Canlı liste

Öğretmen senaryosu. Her satır gösterilir.

- [ ] Bot çevrimiçi, `/ping` yanıtlar.
- [ ] Oyuncu osu! hesabını kodla bağlar.
- [ ] Süreç kapanıp açılınca profil durur.
- [ ] Organizatör turnuva açar. Başka rol açamaz.
- [ ] İki veya daha fazla bağlı oyuncu katılır. Bağsız oyuncu katılamaz.
- [ ] Başlatınca ağaç, kayıtlı oyuncularla kurulur. Bye varsa üst turda görünür.
- [ ] Uyuşan sonuç kaydolur, kazanan ilerler.
- [ ] Faz 07 varsa puanlar güncellenir ve `/siralama` değişir.
- [ ] Yetkisiz `/sonuc duzelt` ve `/turnuva olustur` reddedilir.
- [ ] Boş parametre veya olmayan maç süreci düşürmez; çağırana Türkçe uyarı gider.

### Kurulum yazısı

- [ ] `README.md` mevcut cümlesi durur. Üzerine kurulum eklenir: Node.js 26.14.0, `npm install`, `.env.example` kopyası, davet, `node src/index.js`.
- [ ] Komut tablosu: ad, kim kullanır, tek cümle.
- [ ] Gizli anahtarın repoya konmayacağı yazılır.
- [ ] Sürekli açık tutmak için tek süreç notu (örnek: `systemd` birimi veya açık terminal). Sunumda terminal yeter. Ayrı bir bulut araştırması yok.

### Son kontrol

- [ ] `git grep` ile token benzeri dize yok. `.env` izlenmiyor.
- [ ] Embed rengi yalnızca `src/ui/embed.js` içinde.
- [ ] Yönetici yetkisi istenmemiş.
- [ ] `data/lumia.db` commitlenmemiş.

### Demo

- [ ] Temiz bir klon, README adımları, canlı listenin tamamı.

## Faz 09 — Sonra

Teslim ölçütü değildir. Faz 01–08 bitmeden bu bölüme girilmez. Bir çalışmada tek kutu seçilir.

- **Amaç:** Onaylı çekirdeğin dışında kalan ürün fikirlerini, çekirdeği bozmadan sıraya koymak.
- **Bağımlılık:** Faz 08 kabulü.
- **Bu fazda yok:** Çekirdek komutların yeniden tasarımı. Seçilmeyen kutular.
- **Bitti sayılma:** Seçilen tek kutunun kendi kabulü sağlanır. Diğer kutular açık kalabilir.

- [ ] **Çoklu sunucu.** `DISCORD_GUILD_ID` tekilliği kalkar. Her tablo sunucu kimliği taşır (turnuvalar taşır; oyuncu ve puan için kural yaz). Komutlar sunucu dışına sızmaz. Kabul: iki sunucunun turnuvası birbirine karışmaz.
- [ ] **Çift eleme.** Ayrı tablo. Tek eleme kodu silinmez. Kabul: bir mağlubiyet elenmez, ikincisi eler. `src/bracket.js` tek eleme testleri durur.
- [ ] **Takım.** İki kişilik takım kaydı. ELO takıma yazılmaz; kutu onu istemez. Kabul: takım dağılmadan turnuva biter, tek oyuncu katılımı reddedilir.
- [ ] **Mappool.** Havuz adı ve beatmap kimliği listesi, maç kartında gösterilir. Skor otomatik çekilmez. Kabul: organizatör olmayan havuzu değiştiremez.
- [ ] **Seri başı.** Ağaç kurulurken bağlı profilin pp sırası tohumu değiştirir. Rastgele tohum seçeneği durur. Kabul: faz 05 testleri tohum verilince aynı sonucu verir.
- [ ] **Uzun istatistik.** `/gecmis` sayfalı maç listesi. Yeni puan formülü yok. Kabul: başka oyuncunun gizlenmiş doğrulama kodu listede yoktur.
- [ ] **OAuth kod akışı.** Geri çağırma adresi ve kullanıcı jetonu ister. Bu kutu küçük bir HTTP yüzeyi açar; ayrı güvenlik notu (state, HTTPS, jetonu loglamama) yazılmadan başlanmaz. Profil kodu doğrulaması durur.
- [ ] **Web panel.** Bu deponun teslimi değildir. Ayrı depo kararı. Burada yalnızca “yapılacak” işareti durur, kod açılmaz.
