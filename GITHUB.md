# GitHub — Depo ve Geliştirme Akışı

**Depo:** https://github.com/waeif/lumia-osu-
**Görünürlük:** Herkese açık (public) — gizli anahtarlar depoda yer almaz.

Proje GitHub'da tutulur ve tüm geliştirme GitHub üzerinden yürütülür. Her faz görevi küçük commit'lerle gönderilir, böylece ilerleme commit geçmişinden takip edilebilir.

## Dal (branch) Yapısı

| Dal | Amaç |
|---|---|
| `main` | Her zaman çalışan, sunucuda kullanılabilir sürüm |
| `faz-N-kisa-ad` | Faz çalışması (ör. `faz-5-turnuva`); bitince `main`'e birleştirilir |

## Commit Mesajı Kuralı

`[Faz N] Kısa ve açıklayıcı Türkçe mesaj` — örnek:

```
[Faz 3] Oyuncu ve turnuva tabloları için migration eklendi
[Faz 6] Tek eleme eşleşmelerinde bay (BYE) desteği
```

## Çalışma Akışı

1. `yol-haritasi/faz-N.md` içinden bir `- [ ]` görevi seç.
2. Faz dalında geliştir; `npm run lint` ve `npm test` çalıştır.
3. Test sunucusunda komutu elle dene.
4. Görev kutusunu `- [x]` yap, commit at, `git push`.
5. Faz bitince Pull Request aç → kontrol et → `main`'e birleştir.

## Depo Dışında Tutulanlar (`.gitignore`)

```
node_modules/
.env
.env.*
!.env.example
data/*.db
data/*.db-*
logs/
```

`.env.example` dosyası depoda bulunur; değişken adlarını içerir, gerçek değerleri içermez.

## Sürüm Etiketleri

| Etiket | Ne zaman |
|---|---|
| `v0.1.0` | Faz 2 sonu — bot sunucuya bağlanıyor |
| `v0.5.0` | Faz 6 sonu — uçtan uca turnuva oynanabiliyor |
| `v1.0.0` | Faz 10 sonu — teslim sürümü |
