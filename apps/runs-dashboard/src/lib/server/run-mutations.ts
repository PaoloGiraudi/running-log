import { execute, insertRow } from "./db.js";
import type { D1Database } from "./d1.js";
import { isMockMode } from "./mode.js";
import * as mock from "./mock.js";
import { setRunTags } from "./tags.js";
import type { ManualRunInput, RunEdit } from "#lib/types.js";

// The dashboard's only writes to `runs` (see apps/runs-dashboard/AGENTS.md).
// Ingest stays the sole author of GPS runs; `createManualRun` is the author
// of last resort for runs with no GPX to export (treadmill, gym), and
// `updateRun` corrects any run after the fact - the numbers and the wall
// clock as well as title, shoe, notes, race flag and tags. Everything in that
// row is a human statement about the run, so a correction always wins over
// the track: the detail page trusts the stored duration unless it still looks
// like a legacy raw span.

export const MAX_TITLE = 120;
export const MAX_NOTES = 2000;

/** Apply an edit, replacing the stored tag set. False when the run vanished. */
export async function updateRun(db: D1Database, id: number, edit: RunEdit): Promise<boolean> {
  if (isMockMode()) return mock.updateRun(id, edit);

  const changes = await execute(
    db,
    `UPDATE runs
     SET started_at = ?, duration_s = ?, distance_m = ?,
         title = ?, notes = ?, is_race = ?, shoe_id = ?, shoe_source = 'manual',
         pb_checked_at = NULL, updated_at = ?
     WHERE id = ?`,
    edit.started_at,
    edit.duration_s,
    edit.distance_m,
    edit.title,
    edit.notes,
    edit.isRace ? 1 : 0,
    edit.shoeId,
    new Date().toISOString(),
    id,
  );
  if (changes === 0) return false;

  await setRunTags(db, id, edit.tags);
  return true;
}

/**
 * Log a run that has no GPX (treadmill, gym, a race export that was lost).
 * Everything is the human's own data: distance, duration, wall clock,
 * optional chip splits, optional shoe - so the row is `source='manual'`,
 * `shoe_source='manual'`, `gpx` NULL and `external_id` NULL (nothing to
 * dedup against). Returns the new row id.
 */
export async function createManualRun(db: D1Database, input: ManualRunInput): Promise<number> {
  if (isMockMode()) return mock.createManualRun(input);

  const now = new Date().toISOString();
  const id = await insertRow(
    db,
    `INSERT INTO runs
       (started_at, duration_s, distance_m, title, source, external_id,
        is_race, shoe_id, shoe_source, notes, splits, gpx, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'manual', NULL, ?, ?, 'manual', ?, ?, NULL, ?, ?)`,
    input.started_at,
    input.duration_s,
    input.distance_m,
    input.title,
    input.isRace ? 1 : 0,
    input.shoeId,
    input.notes,
    input.splits ? JSON.stringify(input.splits) : null,
    now,
    now,
  );

  if (input.tags.length > 0) await setRunTags(db, id, input.tags);
  return id;
}
