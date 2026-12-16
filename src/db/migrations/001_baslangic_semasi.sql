-- 001 — Başlangıç şeması (kaynak: docs/veri-modeli.md)
--
-- Kurallar:
--   * Discord kimlikleri (snowflake) TEXT saklanır: JavaScript Number sınırını aşarlar.
--   * Zamanlar TEXT, ISO 8601, UTC: 2026-12-15T13:00:00.000Z
--   * Tüm tablolar STRICT: yanlış türde değer (ör. sayı yerine metin) veritabanı tarafından reddedilir.
--   * Durum alanları CHECK ile yalnızca izinli değerleri kabul eder.
--   * Satırlar silinmez (turnuva iptal edilir, durum değişir); bu yüzden ON DELETE CASCADE yok.

-- ---------------------------------------------------------------------------
-- players — Discord kullanıcısı ↔ osu! hesabı (sunucudan bağımsız)
-- ---------------------------------------------------------------------------
CREATE TABLE players (
  id                  INTEGER PRIMARY KEY,
  discord_id          TEXT    NOT NULL UNIQUE
                        CHECK (length(discord_id) BETWEEN 17 AND 20 AND discord_id NOT GLOB '*[^0-9]*'),
  -- NULL = osu! hesabı bağlı değil. UNIQUE: bir osu! hesabı en fazla bir Discord hesabına bağlı.
  osu_user_id         INTEGER UNIQUE CHECK (osu_user_id > 0),
  osu_username        TEXT,
  osu_country_code    TEXT    CHECK (osu_country_code IS NULL OR length(osu_country_code) = 2),
  osu_rank            INTEGER CHECK (osu_rank IS NULL OR osu_rank > 0),
  osu_pp              REAL    CHECK (osu_pp IS NULL OR osu_pp >= 0),
  osu_avatar_url      TEXT,
  osu_synced_at       TEXT,
  -- Bekleyen doğrulama: bağlama başarılı olunca veya süre dolunca temizlenir.
  verify_code         TEXT,
  verify_osu_user_id  INTEGER CHECK (verify_osu_user_id IS NULL OR verify_osu_user_id > 0),
  verify_expires_at   TEXT,
  verify_attempts     INTEGER NOT NULL DEFAULT 0 CHECK (verify_attempts >= 0),
  linked_at           TEXT,
  created_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- Bağlı hesapta kullanıcı adı ve bağlanma zamanı olmalı.
  CHECK (osu_user_id IS NULL OR (osu_username IS NOT NULL AND linked_at IS NOT NULL)),
  -- Doğrulama alanları ya hep birlikte dolu ya hep birlikte boş.
  CHECK ((verify_code IS NULL) = (verify_osu_user_id IS NULL)
     AND (verify_code IS NULL) = (verify_expires_at IS NULL))
) STRICT;

-- ---------------------------------------------------------------------------
-- guild_settings — sunucu ayarları (satır yoksa varsayılanlar geçerlidir)
-- ---------------------------------------------------------------------------
CREATE TABLE guild_settings (
  guild_id                 TEXT PRIMARY KEY
                             CHECK (length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  organizer_role_id        TEXT,
  registration_channel_id  TEXT,
  updated_by               TEXT NOT NULL,
  updated_at               TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

-- ---------------------------------------------------------------------------
-- tournaments
-- ---------------------------------------------------------------------------
CREATE TABLE tournaments (
  id                       INTEGER PRIMARY KEY,
  guild_id                 TEXT    NOT NULL
                             CHECK (length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  name                     TEXT    NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 64),
  description              TEXT    CHECK (description IS NULL OR length(description) <= 500),
  status                   TEXT    NOT NULL DEFAULT 'kayit_acik'
                             CHECK (status IN ('kayit_acik', 'kayit_kapali', 'devam_ediyor', 'tamamlandi', 'iptal')),
  max_participants         INTEGER NOT NULL CHECK (max_participants BETWEEN 2 AND 64),
  best_of                  INTEGER NOT NULL DEFAULT 1 CHECK (best_of IN (1, 3, 5, 7, 9, 11, 13)),
  rank_min                 INTEGER CHECK (rank_min IS NULL OR rank_min > 0),
  rank_max                 INTEGER CHECK (rank_max IS NULL OR rank_max > 0),
  created_by               TEXT    NOT NULL,
  announcement_channel_id  TEXT,
  announcement_message_id  TEXT,
  champion_player_id       INTEGER REFERENCES players (id),
  cancel_reason            TEXT    CHECK (cancel_reason IS NULL OR length(cancel_reason) <= 500),
  created_at               TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  started_at               TEXT,
  finished_at              TEXT,
  CHECK (rank_min IS NULL OR rank_max IS NULL OR rank_min <= rank_max),
  -- Şampiyon yalnızca tamamlanmış turnuvada olur.
  CHECK (champion_player_id IS NULL OR status = 'tamamlandi')
) STRICT;

-- ---------------------------------------------------------------------------
-- tournament_participants — PK ikilisi: aynı oyuncu aynı turnuvaya iki kez katılamaz
-- ---------------------------------------------------------------------------
CREATE TABLE tournament_participants (
  tournament_id     INTEGER NOT NULL REFERENCES tournaments (id),
  player_id         INTEGER NOT NULL REFERENCES players (id),
  seed              INTEGER CHECK (seed IS NULL OR seed >= 1),
  osu_rank_at_join  INTEGER CHECK (osu_rank_at_join IS NULL OR osu_rank_at_join > 0),
  joined_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tournament_id, player_id),
  UNIQUE (tournament_id, seed)
) STRICT;

-- ---------------------------------------------------------------------------
-- matches — eşleşme ağacı (turnuva başlarken tüm turlar tek seferde oluşturulur)
-- ---------------------------------------------------------------------------
CREATE TABLE matches (
  id             INTEGER PRIMARY KEY,
  tournament_id  INTEGER NOT NULL REFERENCES tournaments (id),
  guild_id       TEXT    NOT NULL,  -- kasıtlı tekrar: sorgu sınırlama + indeks
  round          INTEGER NOT NULL CHECK (round >= 1),
  position       INTEGER NOT NULL CHECK (position >= 1),
  player1_id     INTEGER REFERENCES players (id),
  player2_id     INTEGER REFERENCES players (id),
  winner_id      INTEGER REFERENCES players (id),
  player1_score  INTEGER CHECK (player1_score IS NULL OR player1_score >= 0),
  player2_score  INTEGER CHECK (player2_score IS NULL OR player2_score >= 0),
  status         TEXT    NOT NULL DEFAULT 'bekliyor'
                   CHECK (status IN ('bekliyor', 'bildirildi', 'itiraz', 'onaylandi', 'duzeltildi', 'bay')),
  next_match_id  INTEGER REFERENCES matches (id),
  next_slot      INTEGER CHECK (next_slot IS NULL OR next_slot IN (1, 2)),
  confirmed_by   TEXT,
  confirmed_at   TEXT,
  UNIQUE (tournament_id, round, position),
  -- Sonraki maçın bir slotuna yalnızca bir maçın kazananı gidebilir.
  UNIQUE (next_match_id, next_slot),
  -- Oyuncu kendisiyle eşleşemez.
  CHECK (player1_id IS NULL OR player2_id IS NULL OR player1_id <> player2_id),
  -- Kazanan yalnızca maçın iki oyuncusundan biri olabilir.
  CHECK (winner_id IS NULL OR winner_id = player1_id OR winner_id = player2_id),
  -- Sonuçlanmış maçın kazananı vardır.
  CHECK (status NOT IN ('onaylandi', 'duzeltildi', 'bay') OR winner_id IS NOT NULL),
  -- Sonraki maç ve slot birlikte dolu ya da birlikte boş (final maçında ikisi de boş).
  CHECK ((next_match_id IS NULL) = (next_slot IS NULL))
) STRICT;

-- ---------------------------------------------------------------------------
-- match_reports — sonuç bildirimleri (kim neyi bildirdi kaybolmaz)
-- ---------------------------------------------------------------------------
CREATE TABLE match_reports (
  id                   INTEGER PRIMARY KEY,
  match_id             INTEGER NOT NULL REFERENCES matches (id),
  reporter_discord_id  TEXT    NOT NULL,
  winner_id            INTEGER NOT NULL REFERENCES players (id),
  winner_score         INTEGER NOT NULL CHECK (winner_score >= 1),
  loser_score          INTEGER NOT NULL CHECK (loser_score >= 0),
  status               TEXT    NOT NULL DEFAULT 'beklemede'
                         CHECK (status IN ('beklemede', 'kabul', 'itiraz', 'gecersiz')),
  responded_by         TEXT,
  responded_at         TEXT,
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (winner_score > loser_score)
) STRICT;

-- ---------------------------------------------------------------------------
-- player_ratings — sunucu bazlı güncel ELO (başlangıç 1000, taban 100)
-- ---------------------------------------------------------------------------
CREATE TABLE player_ratings (
  guild_id        TEXT    NOT NULL
                    CHECK (length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  player_id       INTEGER NOT NULL REFERENCES players (id),
  elo             INTEGER NOT NULL DEFAULT 1000 CHECK (elo >= 100),
  matches_played  INTEGER NOT NULL DEFAULT 0 CHECK (matches_played >= 0),
  wins            INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses          INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (guild_id, player_id),
  CHECK (wins + losses = matches_played)
) STRICT;

-- ---------------------------------------------------------------------------
-- rating_history — her ELO değişimi (/gecmis ve düzeltmenin geri alınması için)
-- ---------------------------------------------------------------------------
CREATE TABLE rating_history (
  id          INTEGER PRIMARY KEY,
  guild_id    TEXT    NOT NULL,
  player_id   INTEGER NOT NULL REFERENCES players (id),
  match_id    INTEGER NOT NULL REFERENCES matches (id),
  elo_before  INTEGER NOT NULL CHECK (elo_before >= 100),
  elo_after   INTEGER NOT NULL CHECK (elo_after >= 100),
  delta       INTEGER NOT NULL,
  reason      TEXT    NOT NULL CHECK (reason IN ('mac', 'duzeltme_geri_al', 'duzeltme')),
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (delta = elo_after - elo_before)
) STRICT;

-- ---------------------------------------------------------------------------
-- audit_log — kritik işlemler: kim / ne / ne zaman (details içinde gizli değer YOK)
-- ---------------------------------------------------------------------------
CREATE TABLE audit_log (
  id                INTEGER PRIMARY KEY,
  guild_id          TEXT,  -- NULL: sunucudan bağımsız işlem (ör. hesap kaldırma)
  actor_discord_id  TEXT    NOT NULL,
  action            TEXT    NOT NULL CHECK (length(action) BETWEEN 1 AND 64),
  target_type       TEXT,
  target_id         INTEGER,
  details           TEXT    CHECK (details IS NULL OR json_valid(details)),
  created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

-- ---------------------------------------------------------------------------
-- İndeksler
-- players(discord_id), players(osu_user_id), matches(tournament_id, round, position) ve
-- tablo PK'leri UNIQUE/PRIMARY KEY tanımlarıyla otomatik indekslenir; tekrar eklenmez.
-- ---------------------------------------------------------------------------
CREATE INDEX idx_tournaments_guild_status ON tournaments (guild_id, status);

-- Aktif (bitmemiş, iptal edilmemiş) turnuvalar arasında ad sunucu içinde benzersiz.
CREATE UNIQUE INDEX idx_tournaments_guild_active_name ON tournaments (guild_id, name)
  WHERE status NOT IN ('tamamlandi', 'iptal');

CREATE INDEX idx_participants_player       ON tournament_participants (player_id);
CREATE INDEX idx_matches_guild_status      ON matches (guild_id, status);
CREATE INDEX idx_matches_player1           ON matches (player1_id);
CREATE INDEX idx_matches_player2           ON matches (player2_id);
CREATE INDEX idx_match_reports_match       ON match_reports (match_id);
CREATE INDEX idx_player_ratings_guild_elo  ON player_ratings (guild_id, elo DESC);
CREATE INDEX idx_rating_history_player     ON rating_history (guild_id, player_id, created_at);
CREATE INDEX idx_audit_log_guild_created   ON audit_log (guild_id, created_at);
