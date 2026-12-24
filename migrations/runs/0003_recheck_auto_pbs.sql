-- Re-run automatic PB detection with interval and plausibility guards.
-- Manual rows are untouched; derived rows are rebuilt on the next page load.
DELETE FROM personal_bests WHERE source = 'auto';
UPDATE runs SET pb_checked_at = NULL WHERE distance_m >= 1500;
UPDATE runs SET pb_checked_at = 'skipped' WHERE distance_m < 1500;
