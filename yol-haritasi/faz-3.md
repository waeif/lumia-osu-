# Faz 3 — Veritabanı 🔄

**Hedef:** Bot yeniden başlasa da kaybolmayan, tutarlı ve güvenli bir SQLite veri katmanı.
**Ön koşullar:** Faz 2.

## Görevler (TODO)

- [x] `db/connection.js`: better-sqlite3 bağlantısı, `journal_mode = WAL`, `foreign_keys = ON`
- [x] Basit migration sistemi: `db/migrations/001_*.sql` … sırayla çalışır, `schema_version` tablosunda takip
- [x] Tablolar (`001_baslangic_semasi.sql`, ayrıntılar `docs/veri-modeli.md`; tümü `STRICT`):
  - [x] `players` (discord_id UNIQUE, osu_user_id UNIQUE, osu profil önbelleği, doğrulama alanları, linked_at, created_at)
  - [x] `guild_settings` (guild_id, organizer_role_id, registration_channel_id, updated_by, updated_at)
  - [x] `tournaments` (id, guild_id, name, description, status, max_participants, best_of, rank_min/max, created_by, champion_player_id, …)
  - [x] `tournament_participants` (tournament_id, player_id, seed, osu_rank_at_join, joined_at; PK ikilisi)
  - [x] `matches` (id, tournament_id, guild_id, round, position, player1/2_id, winner_id, player1/2_score, status, next_match_id, next_slot, …)
  - [x] `match_reports` (match_id, reporter_discord_id, winner_id, winner_score, loser_score, status, responded_by, …)
  - [x] `player_ratings` (guild_id, player_id, elo, matches_played, wins, losses — sunucu bazlı ELO, Faz 1 kararı)
  - [x] `rating_history` (guild_id, player_id, match_id, elo_before, elo_after, delta, reason, created_at)
  - [x] `audit_log` (guild_id, actor_discord_id, action, target_type, target_id, details JSON, created_at)
- [x] İndeksler: `players.discord_id`, `tournaments(guild_id, status)`, `matches(tournament_id, round, position)` ve `docs/veri-modeli.md` listesindekiler
- [x] `CHECK` kısıtları: durum alanları yalnızca izinli değerler; `max_participants` 2–64
- [ ] Repository katmanı (`db/repositories/*.js`): tüm sorgular hazır (prepared) ifadelerle
- [x] Çok adımlı işlemler (`turnuvayı başlat`, `sonucu onayla`) `db.transaction()` içinde
- [x] Yedekleme betiği: `npm run backup` → `data/backups/lumia-YYYYMMDD.db`
- [ ] Repository testleri (geçici bellek içi veritabanı ile)

## 4 İlke Kontrolü

- **Güvenlik:** Hiçbir sorguda string birleştirme yok, yalnızca parametreli ifadeler (SQL injection yok); veritabanı dosyası Git'te yok.
- **Performans:** WAL modu, hazır ifadeler bir kez derlenip tekrar kullanılıyor; indeksler eklendi.
- **UX:** Veri tutarlılığı sayesinde kullanıcı yarım kalmış turnuva veya kaybolmuş sonuç görmüyor.
- **Arayüz Tasarımı:** — (bu fazda kullanıcıya görünen arayüz yok)

## Kabul Kriterleri

- [ ] Bot kapatılıp açıldığında oyuncu ve turnuva verisi korunuyor *(başarı ölçütü: veri kalıcılığı)*
- [ ] Aynı oyuncu aynı turnuvaya iki kez eklenemiyor (veritabanı reddediyor)
- [ ] Repository testleri geçiyor
