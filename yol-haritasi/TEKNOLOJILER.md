# Teknolojiler ve Sürümler

> Sürümler 13.12.2026 tarihinde npm kayıt defterinden kontrol edilmiştir. `package.json` içinde **tam sürüm** yazılır (`^` kullanılmaz), `package-lock.json` depoya eklenir.
> **Kural:** Sürüm yükseltmesi ve yeni paket ancak ayrı bir görev olarak, gerekçe ve onayla yapılır.

## Çalışma Ortamı

| Teknoloji | Sürüm | Gerekçe |
|---|---|---|
| Node.js | 26.x LTS ("Lithium") | Uzun süreli destek; yerleşik `fetch`, `--env-file`, `node --test` |
| npm | Node 26 ile gelen | Paket yönetimi |
| JavaScript | ES2024, ES Modules (`"type": "module"`) | Proje önerisinde belirtilen dil |
| Git + GitHub | — | Sürüm kontrolü |

## Uygulama Bağımlılıkları (dependencies)

| Paket | Sürüm | Kullanım amacı |
|---|---|---|
| discord.js | 14.28.1 | Discord botu: slash komutları, embed, buton, seçim menüsü, modal |
| better-sqlite3 | 13.2.0 | SQLite erişimi; senkron ve hızlı, transaction desteği (Node ≥ 22 ister) |
| pino | 10.4.0 | Yapılandırılmış hata ve işlem günlükleri |

Projedeki `.npmrc` dosyası `ignore-scripts=true` içerir: paketlerin kurulum betikleri çalışmaz (güvenlik). better-sqlite3 Windows, Linux ve macOS için hazır derlenmiş dosyalarla gelir, bu yüzden Visual Studio veya derleyici gerekmez.

ORM kullanılmaz: tablolar az ve basit olduğu için SQL migration dosyaları + küçük bir veri erişim katmanı (repository) yeterlidir. Bu, kurulumu ve hata ayıklamayı basit tutar.

## Geliştirme Bağımlılıkları (devDependencies)

| Paket | Sürüm | Kullanım amacı |
|---|---|---|
| vitest | 5.1.2 | Birim ve entegrasyon testleri |
| eslint | 10.17.0 | Kod denetimi |
| @eslint/js | 10.0.1 | ESLint önerilen kurallar |
| globals | 17.15.0 | ESLint için Node global tanımları |
| prettier | 3.10.2 | Kod biçimlendirme |

## Harici Servisler ve API'ler

| Servis | Sürüm | Kullanım | Ortam değişkeni |
|---|---|---|---|
| Discord API | v10 (discord.js 14 üzerinden) | Bot bağlantısı ve etkileşimler | `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID` |
| osu! API | v2 (`https://osu.ppy.sh/api/v2`), OAuth2 client credentials | Oyuncu profili, rank, pp, ülke | `OSU_CLIENT_ID`, `OSU_CLIENT_SECRET` |
| SQLite | better-sqlite3 içindeki sürüm, WAL modu | Kalıcı veri | `DATABASE_PATH` (varsayılan `./data/lumia.db`) |
| osu! IRC (Bancho) | `irc.ppy.sh:6667`, ayrı bot osu! hesabı | Faz 8–9: multiplayer lobisi açma, `!mp` komutları, roll ve skor okuma | `OSU_IRC_USERNAME`, `OSU_IRC_PASSWORD` (osu! hesap ayarları → IRC şifresi) |

**osu! IRC için paket eklenmez:** RomAI'nin kullandığı `bancho.js` GPL-3.0 lisanslıdır ve projeye bağımlılık ekler. Gereken protokol (giriş, PING/PONG, PRIVMSG, kanal katılma) küçük olduğu için Node'un yerleşik `node:net` modülüyle yazılır ve sahte soketle test edilir.

`dotenv` paketi kullanılmaz; Node 26'nın yerleşik `node --env-file=.env` özelliği kullanılır.

## Barındırma (adımlar: `docs/kurulum-sunucu.md`)

| Seçenek | Not |
|---|---|
| Linux VPS / ücretsiz bulut sanal makinesi + pm2 7.1.4 | Önerilen; SQLite dosyası kalıcı diskte durur, pm2 çökmede yeniden başlatır |
| Kalıcı disk sunan PaaS (Railway vb.) | Alternatif; disk kalıcılığı mutlaka kontrol edilmeli |

Kalıcı diski olmayan ortamlar (yeniden başlayınca dosyaları silenler) **kullanılmaz**, çünkü SQLite verisi kaybolur.

## Geliştirme Desteği

| Araç | Kullanım |
|---|---|
| Claude Opus 5.5 | Analiz, kodlama, hata ayıklama, test ve dokümantasyon desteği |
| Grok 4.7 | İkinci görüş, alternatif çözüm ve kod inceleme |
| Cursor (`.cursor/rules`) | AI kurallarının editörde otomatik uygulanması |

AI'ın önerdiği kod doğrudan eklenmez; öğrenci tarafından incelenir ve test edilir.

## Bilinçli Olarak Kullanılmayanlar

- Web çatısı (Express, Next.js vb.) → ilk sürümde web arayüzü yok.
- ORM (Prisma, Drizzle) → gereksiz karmaşıklık.
- osu! API sarmalayıcı paketleri → yerleşik `fetch` yeterli, bağımlılık azalır.
- TypeScript → proje önerisinde dil JavaScript olarak belirlendi; tip güvenliği JSDoc yorumları ile desteklenir.
