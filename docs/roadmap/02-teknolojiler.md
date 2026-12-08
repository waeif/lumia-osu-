# Teknolojiler

Sürümler 8 Aralık 2026 (İstanbul) tarihli kararlı yayınlardır. Faz dosyaları sürüm tekrarlamaz; kurulumda bu sayfa açılır.

`package.json` içinde şapka (`^`) yok. Çalışma zamanı pini Node.js `26.14.0`. Güvenlik yaması için `engines` aralığı `>=26.14.0 <27` kalır. Node 27 alfa kullanılmaz.

## Sabitlenen yığın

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

## Seçim gerekçesi

- **Node 26.14.0.** Bakımda olan 24.23.0 ve 22.23.5 yerine aktif LTS. `better-sqlite3@13.2.0` Node `>=22` ister; ESLint 10 Node `>=24` ister. 26 üçünü de karşılar.
- **discord.js 14.28.1.** Buton ve embed, web arayüzü olmadan teslim deneyimini taşır. Ayrı `discord-api-types` bağımlılığı eklenmez; kütüphane kendi aralığını (`^0.38.50`) çözer.
- **İnce osu! istemcisi.** Üçüncü parti osu paketinin bakımı ve tedarik zinciri teslim riskidir. `fetch` ile iki uç yeter. Jeton bellekte durur, günlüğe yazılmaz, süresi dolmadan yenilenir (`expires_in`, belge örneğinde 86400 sn).
- **better-sqlite3 13.2.0.** Node 26.14.0 belgesinde `node:sqlite` Stability 1.2 (release candidate). Kararlı rozet Node 27 alfadadır. Teslim kararlı sürücü kullanır. Hazırlanmış ifade enjeksiyonu keser; senkron API tek bağlantıda yarışmayı azaltır.
- **zod 4.6.7.** Yetkisiz veya eksik girdi komut gövdesine girmeden döner. Kullanıcıya kısa Türkçe hata kalır.
- **pino redact.** Token sızıntısı bir log satırında biter. Dosya günlüğü repoya girmez (`.gitignore` zaten `*.log`).
- **node:test.** Vitest, Vite akran bağımlılığı getirir. Botun tarayıcısı yok. Daha küçük ağaç, daha az tedarik yüzeyi.

## Kurulacak `package.json` özeti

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

## Bu teslimin dışında

- TypeScript, tsx, ayrı bir tip derleyicisi.
- React, Next, web paneli, OAuth geri çağırma sunucusu.
- Prisma, Drizzle ve başka bir ORM. SQL faz dosyasında görünür kalır.
- PostgreSQL, Redis, kuyruk.
- discord.js 15, `node:sqlite`, osu! API v1.
- Vitest, Jest.
- Docker veya Kubernetes zorunluluğu. Sürekli çalışma notu faz 08’dedir.
- Çoklu dil çerçevesi.

## Sürümlerin bakıldığı yer

- Node 26.14.0, npm 11.21.3, 30 Kasım 2026: <https://nodejs.org/dist/index.json> ve <https://nodejs.org/en/blog/release/v26.14.0>
- Yayın durumları: <https://nodejs.org/en/about/previous-releases>
- `node:sqlite` Stability 1.2: <https://nodejs.org/docs/v26.14.0/api/sqlite.html>
- Paket `latest` etiketleri, 8 Aralık 2026: npm registry (`discord.js`, `better-sqlite3`, `zod`, `dotenv`, `pino`, `eslint`, `@eslint/js`)
- osu! API v2 ve dakikada 60 istek: <https://osu.ppy.sh/docs/>
