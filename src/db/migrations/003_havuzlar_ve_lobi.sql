-- 003 — Mappool'lar ve osu! lobisi (Faz 8)
--
--   * map_pools: sunucunun havuzları (ad sunucuda büyük/küçük harf duyarsız benzersiz, ELO).
--   * map_pool_maps: havuzdaki slotlar (NM1…NM6, HD1…, HR1…, DT1…, FM1…, TB) ve map bilgisi
--     önbelleği (osu! API'den eklenirken bir kez okunur; maç sırasında API'ye gidilmez).
--   * ranked_matches: osu! lobi ID'si, seçilen havuz, roll sonuçları, ilk seçimi yapan takım ve
--     sonuç türü (skor / hükmen). Havuz silinirse maçtaki başvuru NULL olur (maç geçmişi kalır).

-- ---------------------------------------------------------------------------
-- map_pools
-- ---------------------------------------------------------------------------
CREATE TABLE map_pools (
  id          INTEGER PRIMARY KEY,
  guild_id    TEXT    NOT NULL
                CHECK (length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 64),
  elo         INTEGER NOT NULL CHECK (elo BETWEEN 100 AND 5000),
  created_by  TEXT    NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

-- ---------------------------------------------------------------------------
-- map_pool_maps
-- ---------------------------------------------------------------------------
CREATE TABLE map_pool_maps (
  pool_id     INTEGER NOT NULL REFERENCES map_pools (id) ON DELETE CASCADE,
  slot        TEXT    NOT NULL
                CHECK (slot GLOB 'NM[1-6]' OR slot GLOB 'HD[1-4]' OR slot GLOB 'HR[1-4]'
                       OR slot GLOB 'DT[1-4]' OR slot GLOB 'FM[1-4]' OR slot = 'TB'),
  beatmap_id  INTEGER NOT NULL CHECK (beatmap_id > 0),
  artist      TEXT    NOT NULL CHECK (length(artist) <= 200),
  title       TEXT    NOT NULL CHECK (length(title) <= 200),
  version     TEXT    NOT NULL CHECK (length(version) <= 200),
  stars       REAL    NOT NULL CHECK (stars >= 0),
  PRIMARY KEY (pool_id, slot),
  UNIQUE (pool_id, beatmap_id)
) STRICT;

-- ---------------------------------------------------------------------------
-- ranked_matches — lobi bilgileri
-- ---------------------------------------------------------------------------
ALTER TABLE ranked_matches ADD COLUMN lobby_id INTEGER CHECK (lobby_id IS NULL OR lobby_id > 0);
ALTER TABLE ranked_matches ADD COLUMN map_pool_id INTEGER REFERENCES map_pools (id) ON DELETE SET NULL;
ALTER TABLE ranked_matches ADD COLUMN team1_roll INTEGER
  CHECK (team1_roll IS NULL OR team1_roll BETWEEN 0 AND 100);
ALTER TABLE ranked_matches ADD COLUMN team2_roll INTEGER
  CHECK (team2_roll IS NULL OR team2_roll BETWEEN 0 AND 100);
ALTER TABLE ranked_matches ADD COLUMN first_pick_team INTEGER
  CHECK (first_pick_team IS NULL OR first_pick_team IN (1, 2));
-- Tamamlanmış maçın sonuç türü: 'skor' (oynandı) veya 'hukmen' (rakip lobiye gelmedi).
ALTER TABLE ranked_matches ADD COLUMN result_type TEXT
  CHECK (result_type IS NULL OR result_type IN ('skor', 'hukmen'));

UPDATE ranked_matches SET result_type = 'skor' WHERE status = 'tamamlandi';

-- ---------------------------------------------------------------------------
-- İndeksler
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX idx_map_pools_guild_name ON map_pools (guild_id, name COLLATE NOCASE);
CREATE INDEX idx_map_pools_guild_elo          ON map_pools (guild_id, elo);
-- 24 saat zaman aşımı taraması (tüm sunucular, bitmemiş maçlar)
CREATE INDEX idx_ranked_matches_status_created ON ranked_matches (status, created_at);
