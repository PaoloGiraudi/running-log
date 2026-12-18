-- Running Log initial schema.
-- Apply only by adding new numbered migrations; never edit a migration that
-- has been applied to a deployed database.

-- ---------------------------------------------------------------------------
-- sizes: clothing and shoe sizes per brand, with an optional model.
-- ---------------------------------------------------------------------------
CREATE TABLE sizes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  brand       TEXT NOT NULL,            -- e.g. 'Example Brand'
  item_type   TEXT NOT NULL,            -- 'shoes','pants','shirt','jacket',... free text
  model       TEXT,                     -- optional specific model, nullable
  size        TEXT NOT NULL,            -- brand's printed label: 'M','32','EU 42'
  system      TEXT,                     -- 'EU','US','UK','JP' or NULL
  notes       TEXT,                     -- free text
  updated_at  TEXT NOT NULL             -- ISO-8601 UTC
);

-- One generic row per (brand, item_type) when model is NULL,
-- one row per (brand, item_type, model) when model is set.
CREATE UNIQUE INDEX idx_sizes_unique ON sizes(brand, item_type, COALESCE(model, ''));
CREATE INDEX idx_sizes_brand ON sizes(brand);
CREATE INDEX idx_sizes_item_type ON sizes(item_type);

-- ---------------------------------------------------------------------------
-- shoes: running-shoe rotation. One row per pair owned.
-- ---------------------------------------------------------------------------
CREATE TABLE shoes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  brand        TEXT NOT NULL,             -- e.g. 'Example Brand'
  model        TEXT NOT NULL,             -- e.g. 'Daily Trainer'
  nickname     TEXT,                      -- friendly label, nullable
  purchased_on TEXT,                      -- ISO-8601 date (UTC), nullable
  retired_on   TEXT,                      -- ISO-8601 date, NULL = still in use
  is_default   INTEGER NOT NULL DEFAULT 0, -- 1 = default shoe for new ingest runs
  notes        TEXT,
  created_at   TEXT NOT NULL              -- ISO-8601 UTC
);

-- At most one default shoe at a time.
CREATE UNIQUE INDEX idx_shoes_default ON shoes(is_default) WHERE is_default = 1;

-- ---------------------------------------------------------------------------
-- runs: one row per run, GPS or manual. Average pace is derived in v_runs.
-- ---------------------------------------------------------------------------
CREATE TABLE runs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at  TEXT NOT NULL,              -- ISO-8601 UTC
  duration_s  INTEGER NOT NULL,           -- seconds, pause-excluded moving time
  distance_m  INTEGER NOT NULL,           -- meters
  title       TEXT,                       -- auto-generated or free text
  source      TEXT NOT NULL,              -- 'fitotrack','manual','gpx', ...
  external_id TEXT,                       -- dedup key, NULL when none
  is_race     INTEGER NOT NULL DEFAULT 0, -- 0/1
  shoe_id     INTEGER REFERENCES shoes(id) ON DELETE SET NULL,
  shoe_source TEXT NOT NULL DEFAULT 'none', -- 'none','ingest','manual'
  notes       TEXT,
  splits      TEXT,                       -- optional stored cumulative split times
  gpx         TEXT,                       -- raw GPX 1.1 XML, optional (GPS runs)
  created_at  TEXT NOT NULL,              -- ISO-8601 UTC
  updated_at  TEXT NOT NULL               -- ISO-8601 UTC
);

-- Idempotent imports: at most one run per (source, external_id).
CREATE UNIQUE INDEX idx_runs_source_external
  ON runs(source, external_id) WHERE external_id IS NOT NULL;

-- Multiple NULL external_id rows are allowed (manual runs without an id).
CREATE INDEX idx_runs_started_at ON runs(started_at);
CREATE INDEX idx_runs_shoe ON runs(shoe_id);

-- ---------------------------------------------------------------------------
-- personal_bests: every PB ever set, kept as history. The current PB per
-- distance is min(time_s); see v_current_pbs.
-- ---------------------------------------------------------------------------
CREATE TABLE personal_bests (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  distance_m  INTEGER NOT NULL,           -- official distance: 5000, 10000, 21097, ...
  label       TEXT NOT NULL,              -- '5k','10k','half marathon','marathon',...
  time_s      INTEGER NOT NULL,           -- seconds
  achieved_on TEXT NOT NULL,              -- ISO-8601 date (UTC)
  run_id      INTEGER REFERENCES runs(id) ON DELETE SET NULL, -- NULL if not tied to a run
  notes       TEXT,
  created_at  TEXT NOT NULL               -- ISO-8601 UTC
);

CREATE INDEX idx_pbs_distance ON personal_bests(distance_m);

-- ---------------------------------------------------------------------------
-- settings: presentation preferences, one row per verified Access email.
-- ---------------------------------------------------------------------------
CREATE TABLE settings (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL UNIQUE,        -- from the verified Access JWT
  name       TEXT NOT NULL,               -- header label
  tz         TEXT NOT NULL,               -- IANA timezone
  created_at TEXT NOT NULL,               -- ISO-8601 UTC
  updated_at TEXT NOT NULL                -- ISO-8601 UTC
);

-- ---------------------------------------------------------------------------
-- tags / run_tags: free-form labels on runs.
-- ---------------------------------------------------------------------------
CREATE TABLE tags (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE, -- normalized: lowercase, trimmed
  created_at TEXT NOT NULL                        -- ISO-8601 UTC
);

CREATE TABLE run_tags (
  run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (run_id, tag_id)
);

CREATE INDEX idx_run_tags_tag ON run_tags(tag_id);

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------
CREATE VIEW v_runs AS
SELECT
  id, started_at, title, distance_m, duration_s, source, external_id,
  is_race, shoe_id, notes, splits, created_at, updated_at,
  ROUND(duration_s * 1000.0 / NULLIF(distance_m, 0), 1) AS avg_pace_s_per_km,
  printf('%d''%02d"',
    CAST(duration_s * 1000.0 / NULLIF(distance_m, 0) AS INTEGER) / 60,
    CAST(duration_s * 1000.0 / NULLIF(distance_m, 0) AS INTEGER) % 60
  ) AS avg_pace
FROM runs;

CREATE VIEW v_shoe_mileage AS
SELECT
  s.id, s.brand, s.model, s.nickname, s.retired_on,
  COUNT(r.id) AS runs,
  ROUND(COALESCE(SUM(r.distance_m), 0) / 1000.0, 2) AS total_km
FROM shoes s
LEFT JOIN runs r ON r.shoe_id = s.id
GROUP BY s.id;

CREATE VIEW v_current_pbs AS
SELECT b.id, b.distance_m, b.label, b.time_s, b.achieved_on, b.run_id, b.notes
FROM personal_bests b
WHERE b.time_s = (
  SELECT MIN(time_s) FROM personal_bests WHERE distance_m = b.distance_m
)
ORDER BY b.distance_m;
