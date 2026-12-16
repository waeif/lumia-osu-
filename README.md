# Lumia — osu! Discord Turnuva ve Rekabetçi Eşleştirme Botu

Discord tabanlı osu! turnuva ve ranked matchmaking botu. İlk sürüm yalnızca Discord botudur; web paneli yoktur.

## Yol Haritası

- [Ana dizin ve fazlar](yol-haritasi/YOL_HARITASI.md)
- [Teknolojiler ve sürümler](yol-haritasi/TEKNOLOJILER.md)
- Fazlar: [1](yol-haritasi/faz-1.md) · [2](yol-haritasi/faz-2.md) · [3](yol-haritasi/faz-3.md) · [4](yol-haritasi/faz-4.md) · [5](yol-haritasi/faz-5.md) · [6](yol-haritasi/faz-6.md) · [7](yol-haritasi/faz-7.md) · [8](yol-haritasi/faz-8.md) · [9](yol-haritasi/faz-9.md) · [10](yol-haritasi/faz-10.md)

## AI Kuralları

`.cursor/rules/` — öncelik sırası: Güvenlik → Performans ve Hız → Kullanıcı Deneyimi → Discord Arayüz Tasarımı. Claude ve Grok için: [AGENTS.md](AGENTS.md).

## Geliştirme Akışı

[GITHUB.md](GITHUB.md)

## Kurulum ve Çalıştırma

Gereken: Node.js 26 LTS, Git.

```
npm ci                      # paketleri package-lock.json'daki tam sürümlerle kur
copy .env.example .env      # Windows (Linux/macOS: cp .env.example .env), sonra değerleri doldur
npm run deploy-commands     # slash komutlarını test sunucusuna kaydet (komut değişince tekrar çalıştır)
npm start                   # botu başlat (Ctrl+C ile durur); ilk açılışta data/lumia.db oluşturulur
```

| Komut | Ne yapar |
|---|---|
| `npm test` | Birim testlerini çalıştırır |
| `npm run lint` / `npm run lint:fix` | Kod hatalarını denetler / düzeltilebilenleri düzeltir |
| `npm run format` / `npm run format:check` | Kodu biçimlendirir / yalnızca kontrol eder |
| `npm run deploy-commands:global` | Komutları tüm sunuculara kaydeder (yayın) |
| `npm run backup` | Veritabanı yedeği alır → `data/backups/lumia-YYYYMMDD.db` (bot çalışırken de güvenli) |

Windows PowerShell'de `npm` betik engeline takılırsa `npm.cmd` kullanın (ör. `npm.cmd start`).
