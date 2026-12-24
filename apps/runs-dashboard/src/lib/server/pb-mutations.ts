import { execute, insertRow } from "./db.js";
import type { D1Database } from "./d1.js";
import { isMockMode } from "./mode.js";
import * as mock from "./mock.js";
import type { PbCreate, PbEdit } from "#lib/types.js";

// The dashboard's only writes to `personal_bests`. Rows are the full history:
// nothing is ever deleted, and `v_current_pbs` derives the current record.
// `run_id` stays untouched here: linking a PB to its run is an ingest/race
// concern, not something a hand-entered form needs to guess.

export const MAX_PB_FIELD = 40;

/** Record a PB by hand. Returns the new row id. */
export async function createPb(db: D1Database, pb: PbCreate): Promise<number> {
  if (isMockMode()) return mock.createPb(pb);

  return insertRow(
    db,
    `INSERT INTO personal_bests (distance_m, label, time_s, achieved_on, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    pb.distance_m,
    pb.label,
    pb.time_s,
    pb.achieved_on,
    pb.notes,
    new Date().toISOString(),
  );
}

/** Correct an entry (time, date, distance, notes). False when the id is gone. */
export async function updatePb(db: D1Database, id: number, edit: PbEdit): Promise<boolean> {
  if (isMockMode()) return mock.updatePb(id, edit);

  const changes = await execute(
    db,
    `UPDATE personal_bests
     SET distance_m = ?, label = ?, time_s = ?, achieved_on = ?, notes = ?,
         source = 'manual'
     WHERE id = ?`,
    edit.distance_m,
    edit.label,
    edit.time_s,
    edit.achieved_on,
    edit.notes,
    id,
  );
  return changes > 0;
}
