// Automatically detect each run's fastest standard-distance efforts. Pending
// runs (newest first) are processed incrementally: each request analyses a
// small bounded batch and commits each run in its own atomic batch, so a
// backlog never exceeds the Worker CPU budget and progress survives a failure
// part-way through. Derived efforts live in personal_bests rows with
// source='auto'; manual rows are never touched. Interval sessions and
// implausible efforts are skipped.

import { parseGpxPoints } from "#lib/gpx.js";
import {
  effortsArePlausible,
  fastestEffortsFromPath,
  fastestEffortsFromStoredRun,
} from "#lib/pb-efforts.js";
import type { BestEffort } from "#lib/pb-efforts.js";
import { standardPbLabel } from "#lib/pbs.js";
import { detectIntervals, routeSamples } from "#lib/runmath.js";
import { localDate } from "#lib/tz.js";
import type { StoredSplit } from "#lib/types.js";
import { executeBatch, queryAll, type Statement } from "./db.js";
import type { D1Database } from "./d1.js";
import { isMockMode } from "./mode.js";

/**
 * Pending runs analysed per request by default. Cloudflare Workers on the free
 * plan have a small CPU budget per invocation; parsing one GPX track is
 * already a measurable share of it, so page requests do one run at a time and
 * the backlog drains across subsequent requests.
 */
export const PB_SYNC_PER_REQUEST = 1;

/** Runs fetched per D1 query when a caller explicitly asks for a larger batch. */
const PB_SYNC_QUERY_CHUNK = 8;

interface PendingRun {
  id: number;
  started_at: string;
  distance_m: number;
  duration_s: number;
  splits: unknown;
  title: string;
  gpx: string | null;
  interval_tag: number;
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

function isIntervalRun(run: PendingRun): boolean {
  if (Number(run.interval_tag) === 1) return true;
  return /interval/i.test(run.title ?? "");
}

function effortsForRun(run: PendingRun): BestEffort[] {
  if (isIntervalRun(run)) return [];
  const splits = parseSplits(run.splits);
  let efforts: BestEffort[];

  if (run.gpx) {
    try {
      const pts = parseGpxPoints(run.gpx);
      if (detectIntervals(pts)) return [];
      const samples = routeSamples(pts);
      const total = samples[samples.length - 1];
      if (!isRunNumericallyCorrected(run.distance_m, run.duration_s, total.d, total.t)) {
        efforts = fastestEffortsFromPath(samples);
        return effortsArePlausible(efforts) ? efforts : [];
      }
    } catch {
      // Corrupt/unusable GPX falls through to the stored numbers.
    }
  }

  efforts = fastestEffortsFromStoredRun(run.distance_m, run.duration_s, splits);
  return effortsArePlausible(efforts) ? efforts : [];
}

function toPendingRun(row: Record<string, unknown>): PendingRun {
  return {
    id: Number(row.id),
    started_at: String(row.started_at),
    distance_m: Number(row.distance_m),
    duration_s: Number(row.duration_s),
    splits: row.splits,
    title: typeof row.title === "string" ? row.title : "",
    gpx: typeof row.gpx === "string" ? row.gpx : null,
    interval_tag: Number(row.interval_tag),
  };
}

/**
 * Analyse one pending run and materialise its automatic efforts as
 * personal_bests rows in a single atomic batch. True when this call marked the
 * run checked (false if another request got there first).
 */
async function syncPendingRun(db: D1Database, row: Record<string, unknown>, tz: string) {
  const run = toPendingRun(row);
  const efforts = effortsForRun(run);
  const achievedOn = localDate(run.started_at, tz);
  const now = new Date().toISOString();
  const statements: Statement[] = [
    {
      sql: "DELETE FROM personal_bests WHERE source = 'auto' AND run_id = ?",
      args: [run.id],
    },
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
  const updateIndex = statements.length;
  statements.push({
    sql: "UPDATE runs SET pb_checked_at = ? WHERE id = ? AND pb_checked_at IS NULL",
    args: [now, run.id],
  });

  const results = await executeBatch(db, statements);
  return Number(results[updateIndex]?.meta?.changes ?? 0) > 0;
}

/**
 * Analyse pending runs newest first and materialise their automatic efforts as
 * personal_bests rows. Defaults to a small per-request budget
 * (`PB_SYNC_PER_REQUEST`); callers may pass a larger limit for explicit
 * backfills. Each run is committed on its own, so one failure cannot discard
 * progress on runs already processed. Returns how many runs were checked.
 */
export async function syncPendingRunPbs(
  db: D1Database,
  tz: string,
  limit = PB_SYNC_PER_REQUEST,
): Promise<number> {
  if (isMockMode() || limit <= 0) return 0;

  let processed = 0;
  let synced = 0;
  while (processed < limit) {
    const chunkSize = Math.min(PB_SYNC_QUERY_CHUNK, limit - processed);
    const pending = await queryAll<Record<string, unknown>>(
      db,
      `SELECT r.id, r.started_at, r.distance_m, r.duration_s, r.splits,
              r.title, r.gpx,
              EXISTS (
                SELECT 1 FROM run_tags rt JOIN tags t ON t.id = rt.tag_id
                WHERE rt.run_id = r.id AND t.name IN ('interval', 'intervals')
              ) AS interval_tag
       FROM runs r
       WHERE r.pb_checked_at IS NULL
       ORDER BY r.started_at DESC
       LIMIT ?`,
      chunkSize,
    );
    if (pending.length === 0) break;

    for (const row of pending) {
      if (await syncPendingRun(db, row, tz)) synced++;
      processed++;
    }
    if (pending.length < chunkSize) break;
  }
  return synced;
}
