# Veri Modeli ve Durum Makineleri

> Faz 1 çıktısı. Tablolar Faz 3'te SQL migration olarak yazılır. Kurallar:
> - Discord ID'leri (snowflake) **TEXT** saklanır — JavaScript `Number` sınırını aşarlar.
> - Zamanlar **TEXT, ISO 8601, UTC** (`2026-12-15T13:00:00.000Z`).
> - Sunucuya ait her tabloda `guild_id` vardır; her sorgu `guild_id` ile sınırlanır.
> - `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`.

## ER Diyagramı

```mermaid
erDiagram
    players ||--o{ tournament_participants : "katılır"
    players ||--o{ player_ratings : "sunucu ELO'su"
    players ||--o{ rating_history : "puan değişimi"
    players ||--o{ match_reports : "bildirir"
    guild_settings ||--o{ tournaments : "sunucu"
    tournaments ||--o{ tournament_participants : "içerir"
    tournaments ||--o{ matches : "eşleşme ağacı"
    matches ||--o{ match_reports : "bildirimler"
    matches ||--o{ rating_history : "neden"
    matches |o--o| matches : "sonraki maç"

    players {
        INTEGER id PK
        TEXT discord_id UK
        INTEGER osu_user_id UK "NULL = bağlı değil"
        TEXT osu_username
        TEXT osu_country_code
        INTEGER osu_rank
        REAL osu_pp
        TEXT osu_avatar_url
        TEXT osu_synced_at
        TEXT verify_code "bekleyen doğrulama"
        INTEGER verify_osu_user_id
        TEXT verify_expires_at
        INTEGER verify_attempts
        TEXT linked_at
        TEXT created_at
    }
    guild_settings {
        TEXT guild_id PK
        TEXT organizer_role_id
        TEXT registration_channel_id
        TEXT updated_by
        TEXT updated_at
    }
    tournaments {
        INTEGER id PK
        TEXT guild_id
        TEXT name
        TEXT description
        TEXT status
        INTEGER max_participants
        INTEGER best_of
        INTEGER rank_min
        INTEGER rank_max
        TEXT created_by
        TEXT announcement_channel_id
        TEXT announcement_message_id
        INTEGER champion_player_id FK
        TEXT cancel_reason
        TEXT created_at
        TEXT started_at
        TEXT finished_at
    }
    tournament_participants {
        INTEGER tournament_id PK,FK
        INTEGER player_id PK,FK
        INTEGER seed
        INTEGER osu_rank_at_join
        TEXT joined_at
    }
    matches {
        INTEGER id PK
        INTEGER tournament_id FK
        TEXT guild_id
        INTEGER round
        INTEGER position
        INTEGER player1_id FK
        INTEGER player2_id FK
        INTEGER winner_id FK
        INTEGER player1_score
        INTEGER player2_score
        TEXT status
        INTEGER next_match_id FK
        INTEGER next_slot "1 veya 2"
        TEXT confirmed_by
        TEXT confirmed_at
    }
    match_reports {
        INTEGER id PK
        INTEGER match_id FK
        TEXT reporter_discord_id
        INTEGER winner_id FK
        INTEGER winner_score
        INTEGER loser_score
        TEXT status
        TEXT responded_by
        TEXT responded_at
        TEXT created_at
    }
    player_ratings {
        TEXT guild_id PK
        INTEGER player_id PK,FK
        INTEGER elo
        INTEGER matches_played
        INTEGER wins
        INTEGER losses
        TEXT updated_at
    }
    rating_history {
        INTEGER id PK
        TEXT guild_id
        INTEGER player_id FK
        INTEGER match_id FK
        INTEGER elo_before
        INTEGER elo_after
        INTEGER delta
        TEXT reason
        TEXT created_at
    }
    audit_log {
        INTEGER id PK
        TEXT guild_id
        TEXT actor_discord_id
        TEXT action
        TEXT target_type
        INTEGER target_id
        TEXT details "JSON, gizli değer içermez"
        TEXT created_at
    }
```

## Tablolar

### `players` — Discord kullanıcısı ↔ osu! hesabı (sunucudan bağımsız)
- `discord_id` UNIQUE, `osu_user_id` UNIQUE → **bir osu! hesabı en fazla bir Discord hesabına bağlı**.
- `osu_*` alanları profil önbelleğidir; `osu_synced_at` 5 dakikadan eskiyse API'den yenilenir.
- `verify_*` alanları bekleyen doğrulamayı tutar; bağlama başarılı olunca veya süre dolunca temizlenir.

### `guild_settings` — sunucu ayarları
Satır yoksa varsayılan: organizatör = yalnızca `ManageGuild` sahipleri, duyuru kanalı = komutun kullanıldığı kanal.

### `tournaments`
- `status` CHECK: `kayit_acik | kayit_kapali | devam_ediyor | tamamlandi | iptal`
- `best_of` CHECK: `IN (1,3,5,7,9,11,13)`; `max_participants` CHECK: `BETWEEN 2 AND 64`
- `announcement_message_id`: Katıl butonlu duyurunun güncellenmesi için.

### `tournament_participants`
- PK `(tournament_id, player_id)` → aynı oyuncu iki kez katılamaz.
- `seed`: turnuva başlarken osu! rankına göre atanır (1 = en iyi).

### `matches` — eşleşme ağacı
- Turnuva başlarken **tüm turların** maçları tek seferde oluşturulur; ileri turlarda `player1_id`/`player2_id` başta boş olur.
- `round` 1 = ilk tur; `position` tur içindeki sıra. Sonraki maç: `round + 1`, `position = ⌈position / 2⌉`, `next_slot` = 1 (tek) / 2 (çift). Kolaylık için `next_match_id` saklanır.
- UNIQUE `(tournament_id, round, position)`.
- `guild_id` kasıtlı olarak tekrar saklanır (sorgu sınırlama + indeks).

### `match_reports` — sonuç bildirimleri
- `status` CHECK: `beklemede | kabul | itiraz | gecersiz`
- Bir maça birden fazla bildirim gelebilir (ters bildirim → itiraz); kim neyi bildirdi kaybolmaz.

### `player_ratings` — sunucu ve mod bazlı ELO (migration 002)
- PK `(guild_id, mode, player_id)`, `mode` CHECK: `1v1 | 2v2`, `elo` taban 100. Başlangıç değeri koddaki `STARTING_ELO` (**1450**); satır ilk puanlı maçta açıkça yazılır, şemadaki `DEFAULT 1000` kullanılmaz.
- ELO yalnızca **eşleştirme maçlarından** değişir (21.12.2026 kararı); 002 öncesi satırlar `1v1` olarak taşındı.
- **Neden sunucu bazlı:** bir sunucudaki maçlar başka sunucunun sıralamasını etkilemesin. Güncel değer `rating_history`'den her seferinde hesaplanmaz (`/siralama` hızlı kalsın).

### `rating_history`
- `mode`, `reason` CHECK: `mac | duzeltme_geri_al | duzeltme`
- Her satır **tam olarak bir** maça bağlıdır: `ranked_match_id` (eşleştirme maçı) ya da `match_id` (yalnızca 002 öncesi eski turnuva kayıtları).
- `/gecmis` ve ELO düzeltmesinin geri alınması bu tablodan yapılır.

### `ranked_matches` — eşleştirme maçları (Faz 7, migration 002)
- `mode` CHECK `1v1 | 2v2`; `status` CHECK `lobi_bekliyor | devam_ediyor | tamamlandi | iptal`.
- Kesin sonuç: `winner_team` (1/2), `team1_score`, `team2_score` — yalnızca `tamamlandi` durumunda dolu; kazananın skoru büyük.
- Bekleyen bildirim (Faz 7'nin geçici `/mac sonuc` yolu; Faz 9'da komut kaldırıldı, sütunlar boş kalır): `reported_by`, `reported_team`, `reported_team1_score`, `reported_team2_score`, `reported_at` hep birlikte dolu/boş; bitmiş maçta boş.
- `announcement_channel_id/message_id`: eşleşme duyurusu (sonuç gelince güncellenir).

```mermaid
stateDiagram-v2
    [*] --> lobi_bekliyor: kuyruk eşleştirdi
    lobi_bekliyor --> devam_ediyor: osu! lobisi açıldı (Faz 8)
    lobi_bekliyor --> tamamlandi: hükmen (rakip lobiye gelmedi)
    devam_ediyor --> tamamlandi: sonuç onaylandı / osu!'dan okundu (Faz 9)
    lobi_bekliyor --> iptal: iki takım /mac iptal · 24 saat zaman aşımı
    devam_ediyor --> iptal: iki takım /mac iptal · 24 saat zaman aşımı
```

- İptal (Faz 8, görev 0): `cancel_reason`, `finished_at` yazılır, bekleyen bildirim silinir; **ELO değişmez**. İptal isteği bellekte 5 dk tutulur (`rankedMatchService`); `created_at` üzerinden 24 saatte sonuçlanmayan maçı 10 dk'da bir çalışan tarama iptal eder (`actor = lumia`).

### `ranked_match_players`
- PK `(ranked_match_id, player_id)`, `team` CHECK `1 | 2`, `elo_before`: eşleşme anındaki ELO.
- Takım boyutu (1v1: 1+1, 2v2: 2+2) `rankedTransactions.createRankedMatch` içinde denetlenir.

### `guild_settings.matchmaking_channel_id` (migration 002)
Eşleşme duyurularının kanalı (`/ayarlar eslestirme-kanali`); boşsa duyuru, son kuyruğa girenin kanalına gider.

### `map_pools` ve `map_pool_maps` (Faz 8, migration 003)
- `map_pools`: `guild_id`, `name` (1–64; sunucuda Türkçe harf/büyük-küçük harf duyarsız benzersiz, `lumia_fold`), `elo` (100–5000), `created_by`.
- `map_pool_maps`: PK `(pool_id, slot)`; `slot` CHECK `NM1–6 · HD1–4 · HR1–4 · DT1–4 · FM1–4 · TB`; `UNIQUE (pool_id, beatmap_id)`; `artist/title/version/stars` osu! API önbelleği (eklenirken bir kez). Havuz silinince slotlar `ON DELETE CASCADE`.
- `ranked_matches` (003): `lobby_id` (osu! `#mp_` ID; yazılınca maç `devam_ediyor`), `map_pool_id` (`ON DELETE SET NULL`), `team1_roll`/`team2_roll` (0–100), `first_pick_team` (1|2), `result_type` (`skor` | `hukmen`; eski tamamlanmışlar `skor`).

### `audit_log`
Kritik işlemler: turnuva oluştur/kapat/başlat/iptal, sonuç onayla/düzelt, ayar değişikliği, hesap bağla/kaldır. `details` JSON'unda token, kod vb. gizli değer **yazılmaz**.

## İndeksler (performans adayları)

| İndeks | Kullanan |
|---|---|
| `players(discord_id)` UNIQUE | Her komut (kullanıcıyı bulma) |
| `players(osu_user_id)` UNIQUE | Hesap bağlama çakışma kontrolü |
| `tournaments(guild_id, status)` | Otomatik tamamlama, aktif turnuva listesi |
| `tournaments(guild_id, name)` UNIQUE **WHERE status NOT IN ('tamamlandi','iptal')** | Aktif turnuva adı benzersizliği (kısmi indeks) |
| `tournament_participants(player_id)` | "Kayıtlı olduğum turnuvalar" |
| `matches(tournament_id, round, position)` UNIQUE | Eşleşme ağacı |
| `matches(guild_id, status)` | Bekleyen/itirazlı maçlar |
| `matches(player1_id)`, `matches(player2_id)` | `/sonuc bildir` AC, `/gecmis` |
| `match_reports(match_id)` | Maçın bildirimleri |
| `player_ratings(guild_id, mode, elo DESC)` | `/siralama` |
| `rating_history(guild_id, mode, player_id, created_at)` | ELO geçmişi |
| `rating_history(ranked_match_id)` | Maçın ELO değişimleri |
| `ranked_matches(guild_id, status)` | Bitmemiş eşleştirme maçları |
| `ranked_match_players(player_id)` | "Oyuncu maçta mı", `/gecmis` |
| `audit_log(guild_id, created_at)` | Denetim |

---

## Turnuva Durum Makinesi

```mermaid
stateDiagram-v2
    [*] --> kayit_acik: /turnuva olustur
    kayit_acik --> kayit_kapali: /turnuva kayit-kapat
    kayit_acik --> devam_ediyor: /turnuva baslat (kaydı da kapatır)
    kayit_kapali --> devam_ediyor: /turnuva baslat (≥2 katılımcı)
    devam_ediyor --> tamamlandi: final maçı sonuçlandı (otomatik)
    kayit_acik --> iptal: /turnuva iptal
    kayit_kapali --> iptal: /turnuva iptal
    devam_ediyor --> iptal: /turnuva iptal
    tamamlandi --> [*]
    iptal --> [*]
```

| Durum | Rozet | Katıl | Ayrıl | Sonuç bildir |
|---|---|---|---|---|
| `kayit_acik` | 🟢 Kayıt açık | ✅ | ✅ | — |
| `kayit_kapali` | 🟡 Kayıt kapalı | ❌ (devre dışı) | ✅ | — |
| `devam_ediyor` | 🔵 Devam ediyor | ❌ | ❌ | ✅ |
| `tamamlandi` | ⚪ Tamamlandı | ❌ | ❌ | yalnızca organizatör düzeltmesi |
| `iptal` | 🔴 İptal | ❌ | ❌ | ❌ |

Geçiş kuralları `services/tournamentService.js` içinde **saf fonksiyon** (`canTransition(from, to)`) olarak yazılır ve test edilir. Tanımsız her geçiş reddedilir.

## Maç Durum Makinesi

```mermaid
stateDiagram-v2
    [*] --> bekliyor: ağaç üretildi
    [*] --> bay: rakip yok (ağaç üretilirken)
    bekliyor --> bildirildi: oyuncu bildirdi
    bekliyor --> onaylandi: organizatör bildirdi
    bildirildi --> onaylandi: rakip ✅ Onayla / organizatör onayla
    bildirildi --> itiraz: rakip ⚠️ İtiraz et / ters bildirim
    itiraz --> onaylandi: organizatör bildirimi kabul etti
    itiraz --> duzeltildi: organizatör /sonuc duzelt
    onaylandi --> duzeltildi: organizatör /sonuc duzelt*
    duzeltildi --> duzeltildi: tekrar düzeltme*
    bay --> [*]
```

\* Yalnızca kazananın bir sonraki maçı hâlâ `bekliyor` ise.

| Durum | Anlamı | Kazanan sonraki tura geçti mi | ELO işlendi mi |
|---|---|---|---|
| `bekliyor` | Oynanmayı/bildirilmeyi bekliyor (ileri turlarda oyuncular henüz belli olmayabilir — bildirim için iki oyuncu da dolu olmalı) | — | — |
| `bildirildi` | Bir oyuncu sonuç bildirdi, rakip onayı bekleniyor | Hayır | Hayır |
| `itiraz` | Sonuç tartışmalı, organizatör bekleniyor | Hayır | Hayır |
| `onaylandi` | Sonuç kesin | Evet | Evet |
| `duzeltildi` | Organizatör sonucu değiştirdi | Evet (yeni kazanan) | Evet (geri alındı + yeniden) |
| `bay` | Rakipsiz tur atlama | Evet | **Hayır** |

Bir maç `onaylandi`/`duzeltildi`/`bay` olduğunda tek `db.transaction()` içinde: maç güncellenir → kazanan `next_match_id`'nin ilgili slotuna yazılır → ELO işlenir (bay hariç) → `audit_log`. Final sonuçlanırsa turnuva `tamamlandi` olur.
