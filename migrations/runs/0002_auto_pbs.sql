-- v2: automatically detect standard-distance best efforts from runs.
-- `personal_bests.source` distinguishes derived efforts from hand-entered
-- rows; `runs.pb_checked_at` marks runs already analysed.
ALTER TABLE personal_bests ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';

CREATE UNIQUE INDEX idx_pbs_auto_run_distance
  ON personal_bests(run_id, distance_m)
  WHERE source = 'auto' AND run_id IS NOT NULL;

ALTER TABLE runs ADD COLUMN pb_checked_at TEXT;

CREATE INDEX idx_runs_pb_pending
  ON runs(started_at DESC) WHERE pb_checked_at IS NULL;

-- Runs shorter than the shortest standard distance can never produce a PB.
UPDATE runs SET pb_checked_at = 'skipped' WHERE distance_m < 1500;
