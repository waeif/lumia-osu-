# Tasarım Kararları

> Faz 1 çıktısı: osu! hesap doğrulama, ELO kuralları, eşleşme ağacı, klasör yapısı ve embed şablon taslağı.

## 1. osu! Hesap Doğrulama

**Karar:** Önerilen yöntem — profil "konum" (location) alanına kod yazdırma. OAuth ile kullanıcı girişi gerekmez, web sunucusu gerekmez (kapsam: yalnızca Discord botu).

| Adım | Ayrıntı |
|---|---|
| 1. Kod üretimi | `LUMIA-` + 6 karakter, `crypto.randomInt` ile; karışan karakterler yok (`0 O 1 I L`). Ör. `LUMIA-7K2QX9` |
| 2. Saklama | `players.verify_code`, `verify_osu_user_id`, `verify_expires_at` (= şimdi + **10 dk**), `verify_attempts = 0` |
| 3. Kontrol | `GET /users/{id}/osu` → `location` alanında kod geçiyor mu (büyük/küçük harf duyarsız, boşluklar kırpılır) |
| 4. Bağlama | `db.transaction()`: `osu_user_id` UNIQUE çakışması yoksa bağla, `verify_*` temizle, `audit_log` |

**Güvenlik kuralları**
- Oyuncu başına tek bekleyen kod; yeni `/hesap bagla` eski kodu geçersiz kılar.
- En fazla **5 deneme**, denemeler arası **10 sn** bekleme (osu! API'yi korur).
- Kod, yalnızca kodu alan Discord kullanıcısı için geçerlidir (başkası doğrulayamaz).
- Bağlanmak istenen osu! hesabı başka bir Discord hesabına bağlıysa kod **hiç üretilmez**.
- Kod `audit_log`'a ve log'lara yazılmaz.

**Risk:** osu! API'nin `client_credentials` ile `location` alanını döndürdüğü Faz 4'ün ilk görevinde tek bir istekle doğrulanmalı. Dönmezse yedek: `interests` alanı (aynı akış, farklı alan).

**Sonuç (Faz 4, 16.12.2026):** Gerçek osu! API ile denendi; `location` alanı `client_credentials` ile geliyor ve doğrulama çalışıyor. Kod yedek olarak `interests` alanına da bakar.

## 2. ELO Kuralları

| Kural | Değer |
|---|---|
| Kapsam | **Sunucu bazlı** (`player_ratings`, bkz. [veri-modeli.md](veri-modeli.md)) |
| Başlangıç puanı | **1450** (oyuncunun o sunucudaki ilk puanlı maçında oluşur; 2026-12-29'da 1000'den değişti, RomAI havuzlarıyla uyum için) |
| Beklenen skor | `E_A = 1 / (1 + 10^((R_B − R_A) / 400))` |
| K katsayısı | **32** (sabit — "temel ELO" kapsamı için basit ve anlaşılır) |
| Değişim | `Δ = round(K × (1 − E_kazanan))`; kazanan `+Δ`, kaybeden `−Δ` (sıfır toplamlı) |
| Taban | Puan **100**'ün altına düşmez |
| Skor farkı | Etkilemez (4–0 ile 4–3 aynı) |
| BAY maçları | **Puanı etkilemez**, `rating_history`'ye yazılmaz |
| İptal edilen turnuva | Oynanmış maçların ELO'su **korunur** |
| Düzeltme | Maçın son `rating_history` kayıtları tersine çevrilir (`duzeltme_geri_al`), yeni sonuç güncel puanlarla tekrar hesaplanır (`duzeltme`) |

**Örnek:** 1000 vs 1000 → E = 0,5 → Δ = 16. 1200 (kazanan) vs 1000 → E ≈ 0,76 → Δ = 8. 1000 (kazanan) vs 1200 → E ≈ 0,24 → Δ = 24.

`services/eloService.js` saf fonksiyonlar: `expectedScore(ra, rb)`, `calculateDelta(winnerElo, loserElo, k)`, `applyFloor(elo)`. Yukarıdaki örnekler birim testi olur.

## 3. Eşleşme Ağacı (Tek Eleme)

- Ağaç boyutu: katılımcı sayısından büyük/eşit en küçük 2'nin kuvveti (13 kişi → 16).
- **Seribaşı:** turnuva başlarken osu! global rankı (küçük = iyi). Rankı olmayan (inaktif) oyuncular sona, eşitlikte erken kayıt önce.
- Standart yerleşim (1–16, 8–9, 5–12, 4–13 …) → seribaşı 1 ve 2 ancak finalde karşılaşabilir.
- BAY sayısı = boyut − katılımcı; BAY'lar en üst seribaşlarına verilir, ilk turda iki BAY aynı maça düşmez.
- Ağaç **bir kez** üretilir ve `matches` tablosuna yazılır; sonraki isteklerde yeniden hesaplanmaz.
- `services/bracketService.js` saf fonksiyon: `generateBracket(seededPlayerIds) → maç listesi`. 2, 3, 5, 8, 13, 64 kişiyle test edilir.

## 4. Klasör Yapısı

```
lumia-osu-/
  src/
    index.js                 # giriş: env kontrolü, client, etkileşim yönlendirme
    config.js                # ortam değişkenleri; eksikse açık hata ile durur
    deploy-commands.js       # npm run deploy-commands
    commands/                # her üst slash komut bir dosya
      hesap.js  profil.js  turnuva.js  eslesmeler.js
      sonuc.js  siralama.js  gecmis.js  ayarlar.js  yardim.js
    interactions/            # buton, menü, modal, autocomplete işleyicileri
      buttons.js  modals.js  autocomplete.js
    services/                # iş kuralları — Discord'dan bağımsız, saf, test edilebilir
      accountService.js      # kod üretimi, doğrulama kuralları
      tournamentService.js   # durum geçişleri, katılım kuralları
      bracketService.js      # ağaç üretimi, seribaşı
      matchService.js        # sonuç bildirme/onay/düzeltme kuralları
      eloService.js          # ELO hesaplama
      osuApi.js              # osu! API v2 — tek erişim noktası (fetch, token, önbellek)
    db/
      connection.js          # better-sqlite3, WAL, foreign_keys
      migrate.js
      migrations/001_init.sql
      repositories/          # tek veritabanı erişim yolu, hazır ifadeler
        playerRepo.js  guildSettingsRepo.js  tournamentRepo.js
        matchRepo.js  ratingRepo.js  auditRepo.js
    lib/
      embeds.js              # ortak embed şablonları + palet
      constants.js           # renkler, emojiler, durum rozetleri
      permissions.js         # isOrganizer, isGuildAdmin, isMatchPlayer ...
      validation.js          # girdi doğrulama
      errors.js              # UserError (kullanıcıya gösterilir) / iç hata ayrımı
      logger.js              # pino, redact ayarlı
  tests/
    services/  lib/  db/
  docs/
  yol-haritasi/
  data/                      # lumia.db (Git'e eklenmez)
  .env.example
```

## 5. Embed Şablon Taslağı (`lib/embeds.js`)

| Fonksiyon | Renk | Kullanım |
|---|---|---|
| `infoEmbed(title, desc)` | `#8B5CF6` mor | Bilgi, `/yardim`, `/turnuva bilgi` |
| `successEmbed(title, desc)` | `#22C55E` | Katıldın, bağlandı, onaylandı |
| `warningEmbed(title, desc)` | `#F59E0B` | Onay soruları, itiraz |
| `errorEmbed(what, next)` | `#EF4444` | "Ne oldu + ne yapmalısın" formatı zorunlu iki parametre |
| `tournamentEmbed(t, count)` | `#8B5CF6` | Duyuru: rozet + yazılı durum, kontenjan, BO, rank aralığı |
| `bracketEmbed(t, matches, round)` | `#8B5CF6` | Kod bloğunda hizalı eşleşme tablosu |
| `profileEmbed(player, rating)` | `#FF66AA` osu! pembesi | Avatar küçük resim, bayrak, osu! profil bağlantısı |
| `leaderboardEmbed(rows, page)` | `#8B5CF6` | Kod bloğunda hizalı sıralama |

Ortak: altbilgi `Lumia • <turnuva adı>` (turnuva yoksa yalnızca `Lumia`), zaman damgası; başlık ≤ 60 karakter; 25 alan / 6000 karakter sınırı fonksiyon içinde kontrol edilir.

**Durum rozetleri** (her zaman yazıyla birlikte): 🟢 Kayıt açık · 🟡 Kayıt kapalı · 🔵 Devam ediyor · ⚪ Tamamlandı · 🔴 İptal
**Kavram emojileri:** 🏆 turnuva · ⚔️ maç · 📈 ELO · 👤 oyuncu

**Duyuru taslağı:**
```
🏆 Lumia Kış Kupası                      [mor]
Haftalık 1v1 turnuva. Herkes davetli!

Durum         Katılımcı     Format
🟢 Kayıt açık  12/16         BO7
Rank aralığı  Organizatör
#1.000–#50.000  @waeif

[⚔️ Katıl] [🚪 Ayrıl] [ℹ️ Bilgi]
Lumia • Lumia Kış Kupası · bugün 16:20
```

**Eşleşme taslağı (kod bloğu, mobilde taşmaması için ≤ 40 karakter genişlik):**
```
1. Tur
#1 Mrekk        4 - 1  #16 oyuncuX   ✓
#8 oyuncuA      - vs -  #9 oyuncuB    …
#4 oyuncuC      BAY                  →
```
