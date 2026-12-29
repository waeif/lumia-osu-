# Lumia — osu! Discord Turnuva ve Rekabetçi Eşleştirme Botu

Lumia, osu! toplulukları için bir Discord botudur. Oyuncular osu! hesabını bağlar, `/eslestir` ile sıraya girer; Lumia ELO'su yakın rakibi bulur, osu!'da lobiyi açar, ban/pick'i yönetir, skoru okur ve puanları günceller.

İlk sürüm yalnızca Discord botudur; web paneli yoktur.

## Özellikler

- **Hesap bağlama:** osu! profiline yazılan kodla sahiplik doğrulanır
- **Eşleştirme:** 1v1 ve 2v2 kuyruk, bekledikçe genişleyen ELO aralığı
- **osu! lobisi:** davet, havuz oylaması, roll, ban/pick, BO7 ve tiebreaker
- **Otomatik sonuç:** skor BanchoBot'tan okunur, ELO tek işlemde güncellenir
- **Sıralama ve geçmiş:** `/siralama`, `/gecmis`, `/profil`
- **Turnuva modülü:** tek eleme ağacı ve sonuç onayı (varsayılan kapalı, `TOURNAMENTS_ENABLED=true` ile açılır)

## Fazlar

- [x] [Faz 1](yol-haritasi/faz-1.md) — Analiz ve tasarım
- [x] [Faz 2](yol-haritasi/faz-2.md) — Proje altyapısı
- [x] [Faz 3](yol-haritasi/faz-3.md) — Veritabanı
- [x] [Faz 4](yol-haritasi/faz-4.md) — osu! API ve hesap bağlama
- [x] [Faz 5](yol-haritasi/faz-5.md) — Turnuva modülü
- [x] [Faz 6](yol-haritasi/faz-6.md) — Eşleşme ağacı ve sonuç sistemi
- [x] [Faz 7](yol-haritasi/faz-7.md) — ELO, sıralama ve eşleştirme kuyruğu
- [x] [Faz 8](yol-haritasi/faz-8.md) — Map havuzları ve osu! lobisi
- [x] [Faz 9](yol-haritasi/faz-9.md) — Ban/pick, otomatik sonuç, güvenlik ve testler
- [ ] [Faz 10](yol-haritasi/faz-10.md) — Barındırma ve sunum *(kod ve belgeler hazır; sunucuya kurulum ve canlı demo kaldı)*

Ayrıntı: [yol haritası](yol-haritasi/YOL_HARITASI.md) · [teknolojiler ve sürümler](yol-haritasi/TEKNOLOJILER.md)

## Komutlar

| Komut | Ne yapar |
|---|---|
| `/yardim` | Kullanabileceğin komutları ve lobide ne yazacağını gösterir |
| `/hesap bagla` · `dogrula` · `kaldir` | osu! hesabını bağlar, doğrular, kaldırır |
| `/eslestir mod:<1v1\|2v2>` | Eşleştirme sırasına girer |
| `/kuyruk durum` · `ayril` | Sıradaki durumunu gösterir, sıradan çıkarır |
| `/mac iptal` | Bitmemiş maçın iptalini ister (rakip de onaylamalı) |
| `/profil` · `/siralama` · `/gecmis` | ELO, sunucu sıralaması, maç geçmişi |
| `/havuz ekle` · `liste` · `goster` · `sil` | Map havuzları *(Sunucuyu Yönet izni)* |
| `/ayarlar eslestirme-kanali` | Eşleşme duyurularının kanalı *(Sunucuyu Yönet izni)* |

Kullanım: [kullanım kılavuzu](docs/kullanim-kilavuzu.md) · Tüm ayrıntılar: [komutlar](docs/komutlar.md)

## Kurulum

Gereken: Node.js 26 LTS ve Git.

### 1. Discord uygulaması

1. [Discord Developer Portal](https://discord.com/developers/applications) → **New Application**.
2. **General Information** → **Application ID** → `DISCORD_CLIENT_ID`.
3. **Bot** → **Reset Token** → `DISCORD_TOKEN`. Ek "Privileged Intent" açmaya gerek yok.
4. Botu davet et (`APPLICATION_ID` yerine kendi değerini yaz):

   ```
   https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot+applications.commands&permissions=84992
   ```

   İstenen izinler: Kanalı Görüntüle, Mesaj Gönder, Bağlantı Yerleştir, Mesaj Geçmişini Oku.

### 2. osu! uygulaması ve bot hesabı

1. osu.ppy.sh → hesap ayarları → **OAuth** → **Yeni OAuth Uygulaması**. Client ID → `OSU_CLIENT_ID`, Client Secret → `OSU_CLIENT_SECRET`.
2. Lobileri açacak **ayrı** osu! hesabıyla giriş yap → hesap ayarları → **Legacy API** → IRC şifresi oluştur. Kullanıcı adı → `OSU_IRC_USERNAME`, IRC şifresi → `OSU_IRC_PASSWORD` (hesap şifresi değil).

### 3. Çalıştırma

```
git clone https://github.com/waeif/lumia-osu-.git lumia
cd lumia
npm ci                      # paketleri package-lock.json'daki tam sürümlerle kur
copy .env.example .env      # Windows (Linux/macOS: cp .env.example .env), sonra değerleri doldur
npm run deploy-commands     # slash komutlarını test sunucusuna kaydet (komut değişince tekrar)
npm start                   # botu başlat (Ctrl+C ile durur); ilk açılışta data/lumia.db oluşur
```

`/eslestir` için sunucuda en az bir map havuzu olmalı: `/havuz ekle` ya da hazır havuzlar için
`npm run havuz-yukle -- data/havuzlar/romai-1400-1500.json`.

Windows PowerShell `npm` betiğini engellerse `npm.cmd` kullanın (ör. `npm.cmd start`).
Botu 7/24 çalıştırmak için: [sunucuya kurulum](docs/kurulum-sunucu.md).

### Ortam değişkenleri (`.env`)

| Değişken | Zorunlu | Açıklama |
|---|---|---|
| `DISCORD_TOKEN` | ✅ | Bot token'ı |
| `DISCORD_CLIENT_ID` | ✅ | Application ID |
| `DISCORD_GUILD_ID` | Geliştirmede | Test sunucusunun ID'si; havuz yükleme de bunu kullanır |
| `OSU_CLIENT_ID`, `OSU_CLIENT_SECRET` | ✅ | osu! OAuth uygulaması |
| `OSU_IRC_USERNAME`, `OSU_IRC_PASSWORD` | Lobi için | İkisi de boşsa bot açılır ama `/eslestir` maç kurmaz |
| `OSU_IRC_MAX_LOBBIES` | — | Aynı anda açık lobi (1–20, varsayılan 4) |
| `DATABASE_PATH` | — | Varsayılan `./data/lumia.db` |
| `TOURNAMENTS_ENABLED` | — | Turnuva komutları (`true`/`false`, varsayılan `false`) |

### Bir anahtar sızarsa

Hemen yenile, `.env`'i güncelle, botu yeniden başlat. Commit'i silmek yetmez.

- Discord token: Developer Portal → **Bot** → **Reset Token**
- osu! secret: hesap ayarları → **OAuth** → uygulama → **Reset client secret**
- IRC şifresi: hesap ayarları → **Legacy API** → IRC şifresini sil, yenisini oluştur

## Geliştirme

| Komut | Ne yapar |
|---|---|
| `npm test` | Tüm testler (baştan sona maç ve yetki testleri dahil) |
| `npm run lint` / `npm run lint:fix` | Kod hatalarını denetler / düzeltilebilenleri düzeltir |
| `npm run format` / `npm run format:check` | Kodu biçimlendirir / yalnızca kontrol eder |
| `npm run deploy-commands:global` | Komutları tüm sunuculara kaydeder (yayın) |
| `npm run backup` | Yedek alır → `data/backups/lumia-YYYYMMDD.db`, son 7 yedeği tutar (bot çalışırken de güvenli) |
| `npm audit` | Bağımlılıklarda bilinen güvenlik açığı tarar |

- [Test senaryoları ve güvenlik taraması](docs/test-senaryolari.md)
- [Yetki matrisi](docs/yetki-matrisi.md) · [Puanlama](docs/puanlama.md) · [Veri modeli](docs/veri-modeli.md) · [Tasarım kararları](docs/tasarim-kararlari.md)
- [Geliştirme akışı](GITHUB.md) · AI asistan kuralları: [AGENTS.md](AGENTS.md)
