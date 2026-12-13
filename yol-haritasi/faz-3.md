# Faz 3 — Veritabanı ⬜

**Hedef:** Bot yeniden başlasa da kaybolmayan, tutarlı ve güvenli bir SQLite veri katmanı.
**Ön koşullar:** Faz 2.

## Görevler (TODO)

- [ ] `db/connection.js`: better-sqlite3 bağlantısı, `journal_mode = WAL`, `foreign_keys = ON`
- [ ] Basit migration sistemi: `db/migrations/001_*.sql` … sırayla çalışır, `schema_version` tablosunda takip
- [ ] Tablolar:
  - [ ] `players` (discord_id UNIQUE, osu_id UNIQUE, osu_username, country, rating, created_at)
  - [ ] `guild_settings` (guild_id, organizer_role_id, log_channel_id)
  - [ ] `tournaments` (id, guild_id, name, description, max_players, status, created_by, created_at)
  - [ ] `tournament_participants` (tournament_id, player_id, seed, joined_at; UNIQUE ikilisi)
  - [ ] `matches` (id, tournament_id, round, position, player1_id, player2_id, winner_id, score, status)
  - [ ] `match_reports` (match_id, reported_by, winner_id, score, status, reviewed_by)
  - [ ] `rating_history` (player_id, match_id, old_rating, new_rating, change, created_at)
  - [ ] `audit_log` (guild_id, user_id, action, target, details, created_at)
- [ ] İndeksler: `players.discord_id`, `tournaments(guild_id, status)`, `matches(tournament_id, round)`
- [ ] `CHECK` kısıtları: durum alanları yalnızca izinli değerler; `max_players` 2–128
- [ ] Repository katmanı (`db/repositories/*.js`): tüm sorgular hazır (prepared) ifadelerle
- [ ] Çok adımlı işlemler (`turnuvayı başlat`, `sonucu onayla`) `db.transaction()` içinde
- [ ] Yedekleme betiği: `npm run backup` → `data/backups/lumia-YYYYMMDD.db`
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
