-- 002 — Eşleştirme kuyruğu (Faz 7): mod bazlı ELO ve eşleştirme maçları
--
-- Karar (21.12.2026): ELO yalnızca eşleştirme maçlarından hesaplanır, her mod (1v1, 2v2) için ayrı.
--   * player_ratings ve rating_history'ye `mode` eklenir. SQLite birincil anahtarı ALTER ile
--     değiştiremediği için iki tablo yeniden oluşturulur; eski satırlar `1v1` olarak korunur.
--   * rating_history.match_id (turnuva maçı) artık boş olabilir; yeni satırlar ranked_match_id ile
--     eşleştirme maçına bağlanır. Her satır bu ikisinden tam olarak birine bağlıdır.
--   * ranked_matches / ranked_match_players: eşleştirme maçları ve takımları.
--   * guild_settings.matchmaking_channel_id: eşleşme duyurularının kanalı (/ayarlar).
-- Bu iki tabloya başka tablo başvurmadığı için yeniden oluşturmak yabancı anahtarları bozmaz.

-- ---------------------------------------------------------------------------
-- ranked_matches — eşleştirme maçları (lobi_bekliyor → devam_ediyor → tamamlandi / iptal)
-- ---------------------------------------------------------------------------
CREATE TABLE ranked_matches (
  id                       INTEGER PRIMARY KEY,
  guild_id                 TEXT    NOT NULL
                             CHECK (length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  mode                     TEXT    NOT NULL CHECK (mode IN ('1v1', '2v2')),
  status                   TEXT    NOT NULL DEFAULT 'lobi_bekliyor'
                             CHECK (status IN ('lobi_bekliyor', 'devam_ediyor', 'tamamlandi', 'iptal')),
  -- Kesin sonuç (yalnızca tamamlanmış maçta)
  winner_team              INTEGER CHECK (winner_team IS NULL OR winner_team IN (1, 2)),
  team1_score              INTEGER CHECK (team1_score IS NULL OR team1_score >= 0),
  team2_score              INTEGER CHECK (team2_score IS NULL OR team2_score >= 0),
  confirmed_by             TEXT,
  -- Bekleyen bildirim (geçici sonuç yolu /mac sonuc): rakip takım onaylayınca kesinleşir.
  reported_by              TEXT,
  reported_team            INTEGER CHECK (reported_team IS NULL OR reported_team IN (1, 2)),
  reported_team1_score     INTEGER CHECK (reported_team1_score IS NULL OR reported_team1_score >= 0),
  reported_team2_score     INTEGER CHECK (reported_team2_score IS NULL OR reported_team2_score >= 0),
  reported_at              TEXT,
  cancel_reason            TEXT    CHECK (cancel_reason IS NULL OR length(cancel_reason) <= 500),
  announcement_channel_id  TEXT,
  announcement_message_id  TEXT,
  created_at               TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  started_at               TEXT,
  finished_at              TEXT,
  -- Tamamlanmış maçın kazananı ve skoru vardır; diğer durumlarda yoktur.
  CHECK ((status = 'tamamlandi') = (winner_team IS NOT NULL)),
  CHECK ((winner_team IS NULL) = (team1_score IS NULL) AND (winner_team IS NULL) = (team2_score IS NULL)),
  -- Kazanan takımın skoru büyüktür (beraberlik yok).
  CHECK (winner_team IS NULL
         OR (winner_team = 1 AND team1_score > team2_score)
         OR (winner_team = 2 AND team2_score > team1_score)),
  -- Bildirim alanları ya hep dolu ya hep boş; bildirilen skorda beraberlik yok.
  CHECK ((reported_by IS NULL) = (reported_team IS NULL)
     AND (reported_by IS NULL) = (reported_team1_score IS NULL)
     AND (reported_by IS NULL) = (reported_team2_score IS NULL)
     AND (reported_by IS NULL) = (reported_at IS NULL)),
  CHECK (reported_team1_score IS NULL OR reported_team1_score <> reported_team2_score),
  -- Bitmiş maçta bekleyen bildirim kalmaz.
  CHECK (status IN ('lobi_bekliyor', 'devam_ediyor') OR reported_by IS NULL)
) STRICT;

-- ---------------------------------------------------------------------------
-- ranked_match_players — maçtaki oyuncular ve takımları (1v1: 1+1, 2v2: 2+2)
-- elo_before: eşleşme anındaki puan (duyuru ve beklenen skor için)
-- ---------------------------------------------------------------------------
CREATE TABLE ranked_match_players (
  ranked_match_id  INTEGER NOT NULL REFERENCES ranked_matches (id),
  player_id        INTEGER NOT NULL REFERENCES players (id),
  team             INTEGER NOT NULL CHECK (team IN (1, 2)),
  elo_before       INTEGER NOT NULL CHECK (elo_before >= 100),
  PRIMARY KEY (ranked_match_id, player_id)
) STRICT;

-- ---------------------------------------------------------------------------
-- player_ratings — mod bazlı (yeniden oluşturulur)
-- ---------------------------------------------------------------------------
CREATE TABLE player_ratings_new (
  guild_id        TEXT    NOT NULL
                    CHECK (length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  mode            TEXT    NOT NULL CHECK (mode IN ('1v1', '2v2')),
  player_id       INTEGER NOT NULL REFERENCES players (id),
  elo             INTEGER NOT NULL DEFAULT 1000 CHECK (elo >= 100),
  matches_played  INTEGER NOT NULL DEFAULT 0 CHECK (matches_played >= 0),
  wins            INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses          INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (guild_id, mode, player_id),
  CHECK (wins + losses = matches_played)
) STRICT;

INSERT INTO player_ratings_new (guild_id, mode, player_id, elo, matches_played, wins, losses, updated_at)
SELECT guild_id, '1v1', player_id, elo, matches_played, wins, losses, updated_at FROM player_ratings;

DROP TABLE player_ratings;
ALTER TABLE player_ratings_new RENAME TO player_ratings;

-- ---------------------------------------------------------------------------
-- rating_history — mod bazlı; turnuva maçı (eski) veya eşleştirme maçı (yeni)
-- ---------------------------------------------------------------------------
CREATE TABLE rating_history_new (
  id               INTEGER PRIMARY KEY,
  guild_id         TEXT    NOT NULL,
  mode             TEXT    NOT NULL CHECK (mode IN ('1v1', '2v2')),
  player_id        INTEGER NOT NULL REFERENCES players (id),
  match_id         INTEGER REFERENCES matches (id),
  ranked_match_id  INTEGER REFERENCES ranked_matches (id),
  elo_before       INTEGER NOT NULL CHECK (elo_before >= 100),
  elo_after        INTEGER NOT NULL CHECK (elo_after >= 100),
  delta            INTEGER NOT NULL,
  reason           TEXT    NOT NULL CHECK (reason IN ('mac', 'duzeltme_geri_al', 'duzeltme')),
  created_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (delta = elo_after - elo_before),
  CHECK ((match_id IS NULL) <> (ranked_match_id IS NULL))
) STRICT;

INSERT INTO rating_history_new (id, guild_id, mode, player_id, match_id, elo_before, elo_after, delta, reason, created_at)
SELECT id, guild_id, '1v1', player_id, match_id, elo_before, elo_after, delta, reason, created_at
  FROM rating_history;

DROP TABLE rating_history;
ALTER TABLE rating_history_new RENAME TO rating_history;

-- ---------------------------------------------------------------------------
-- guild_settings — eşleşme duyuru kanalı (NULL: komutun kullanıldığı kanal)
-- ---------------------------------------------------------------------------
ALTER TABLE guild_settings ADD COLUMN matchmaking_channel_id TEXT;

-- ---------------------------------------------------------------------------
-- İndeksler (eski tablolarla birlikte silinenler yeniden, mod dahil)
-- ---------------------------------------------------------------------------
CREATE INDEX idx_player_ratings_guild_mode_elo ON player_ratings (guild_id, mode, elo DESC);
CREATE INDEX idx_rating_history_player         ON rating_history (guild_id, mode, player_id, created_at);
CREATE INDEX idx_rating_history_ranked_match   ON rating_history (ranked_match_id);
CREATE INDEX idx_ranked_matches_guild_status   ON ranked_matches (guild_id, status);
CREATE INDEX idx_ranked_match_players_player   ON ranked_match_players (player_id);
