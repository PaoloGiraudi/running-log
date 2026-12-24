// Automatically detect each run's fastest standard-distance efforts. A small
// newest-first batch is processed on page requests so newly ingested runs are
// picked up immediately while a large history backfills gradually without
// scanning every GPX blob in one request. Derived efforts live in
// personal_bests rows with source='auto'; manual rows are never touched.

import { parseGpxPoints } from "#lib/gpx.js";
import { fastestEffortsFromStoredRun, fastestEffortsFromTrack } from "#lib/pb-efforts.js";
import type { BestEffort } from "#lib/pb-efforts.js";
import { standardPbLabel } from "#lib/pbs.js";
import { routeSamples } from "#lib/runmath.js";
import { localDate } from "#lib/tz.js";
import type { StoredSplit } from "#lib/types.js";
import { executeBatch, queryAll, type Statement } from "./db.js";
import type { D1Database } from "./d1.js";
import { isMockMode } from "./mode.js";
import { runGpx } from "./queries.js";

/** Runs checked per page request; keeps the backfill bounded and incremental. */
export const PB_SYNC_BATCH = 4;

interface PendingRun {
  id: number;
  started_at: string;
  distance_m: number;
  duration_s: number;
  splits: unknown;
  has_gpx: number;
}

function parseSplits(value: unknown): StoredSplit[] | null {
  if (typeof value !== "string" || value === "") {
    return Array.isArray(value) ? (value as StoredSplit[]) : null;
  }
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;
    const out: StoredSplit[] = [];
    for (const raw of parsed) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      const km = Number(row.km);
      const time_s = Number(row.time_s);
      if (!Number.isFinite(km) || !Number.isFinite(time_s)) continue;
      out.push({ km, time_s });
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

/**
 * A human correction to distance or duration overrides the track's numbers
 * (the run detail page follows the same rule). Only detect from raw GPX when
 * the stored total still agrees with the track within rounding/GPS noise.
 */
export function isRunNumericallyCorrected(
  storedDistanceM: number,
  storedDurationS: number,
  trackDistanceM: number,
  trackMovingS: number,
): boolean {
  const distanceTolerance = Math.max(25, trackDistanceM * 0.01, storedDistanceM * 0.01);
  const durationTolerance = Math.max(5, trackMovingS * 0.02, storedDurationS * 0.02);
  return (
    Math.abs(storedDistanceM - trackDistanceM) > distanceTolerance ||
    Math.abs(storedDurationS - trackMovingS) > durationTolerance
  );
}

async function effortsForRun(db: D1Database, run: PendingRun): Promise<BestEffort[]> {
  const splits = parseSplits(run.splits);

  if (Number(run.has_gpx) === 1) {
    const gpx = await runGpx(db, run.id);
    if (gpx) {
      try {
        const pts = parseGpxPoints(gpx);
        const samples = routeSamples(pts);
        const total = samples[samples.length - 1];
        if (!isRunNumericallyCorrected(run.distance_m, run.duration_s, total.d, total.t)) {
          return fastestEffortsFromTrack(pts);
        }
      } catch {
        // Corrupt/unusable GPX falls through to the stored numbers.
      }
    }
  }

  return fastestEffortsFromStoredRun(run.distance_m, run.duration_s, splits);
}

/**
 * Analyse up to `limit` unchecked runs, newest first, and materialise their
 * automatic efforts as personal_bests rows. Returns how many runs were checked.
 */
export async function syncPendingRunPbs(
  db: D1Database,
  tz: string,
  limit = PB_SYNC_BATCH,
): Promise<number> {
  if (isMockMode() || limit <= 0) return 0;

  const pending = await queryAll<Record<string, unknown>>(
    db,
    `SELECT id, started_at, distance_m, duration_s, splits, gpx IS NOT NULL AS has_gpx
     FROM runs
     WHERE pb_checked_at IS NULL
     ORDER BY started_at DESC
     LIMIT ?`,
    limit,
  );

  let synced = 0;
  for (const row of pending) {
    const run: PendingRun = {
      id: Number(row.id),
      started_at: String(row.started_at),
      distance_m: Number(row.distance_m),
      duration_s: Number(row.duration_s),
      splits: row.splits,
      has_gpx: Number(row.has_gpx),
    };
    const efforts = await effortsForRun(db, run);
    const now = new Date().toISOString();
    const achievedOn = localDate(run.started_at, tz);
    const statements: Statement[] = [
      { sql: "DELETE FROM personal_bests WHERE source = 'auto' AND run_id = ?", args: [run.id] },
    ];
    for (const effort of efforts) {
      const label = standardPbLabel(effort.distance_m);
      if (!label) continue;
      statements.push({
        sql: `INSERT INTO personal_bests
                (distance_m, label, time_s, achieved_on, run_id, notes, created_at, source)
              VALUES (?, ?, ?, ?, ?, NULL, ?, 'auto')`,
        args: [effort.distance_m, label, effort.time_s, achievedOn, run.id, now],
      });
    }
    statements.push({
      sql: "UPDATE runs SET pb_checked_at = ? WHERE id = ? AND pb_checked_at IS NULL",
      args: [now, run.id],
    });
    const results = await executeBatch(db, statements);
    const changed = Number(results[results.length - 1]?.meta?.changes ?? 0);
    if (changed > 0) synced++;
  }
  return synced;
}
