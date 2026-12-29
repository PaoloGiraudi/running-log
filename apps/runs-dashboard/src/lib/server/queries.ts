import { queryAll, queryFirst } from "./db.js";
import type { D1Database } from "./d1.js";
import { isMockMode } from "./mode.js";
import * as mock from "./mock.js";
import { tagsForRuns } from "./tags.js";
import { mergePbHistory, pickCurrentPbs } from "#lib/pb-history.js";
import { HIDDEN_PB_DISTANCES } from "#lib/pbs.js";
import type {
  CurrentPb,
  LeanRun,
  RunDetail,
  RunListItem,
  Shoe,
  ShoeMileage,
  StoredSplit,
} from "#lib/types.js";

// In dev the dashboard can serve deterministic mock data (see mock.ts) for
// pure UI work: set MOCK_DATA=1 in .dev.vars. By default (unset or 0) it reads
// the local D1 database created by `pnpm run setup`, so real data and the
// Access gate behave exactly like production.

// All queries project explicit columns and take the D1 binding as their first
// argument; nothing here is module-global. The runs.gpx blob is fetched only
// by runGpx() for the run detail page and by pb-sync one pending run at a time
// for PB detection - see the AGENTS.md convention.

// SQLite columns are scalar, but a raw D1 row value is `unknown` (it could be
// a blob). These narrow a field to a primitive instead of `String(value)`,
// which would stringify a possible object to `[object Object]`.
function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint") {
    return value.toString();
  }
  return "";
}

function textOrNull(value: unknown): string | null {
  return value == null ? null : text(value);
}

function shoeLabelExpr(): string {
  // 'brand model', plus 'nickname' in parens when present.
  return `TRIM(s.brand || ' ' || s.model) || CASE WHEN s.nickname IS NOT NULL AND s.nickname != ''
		THEN ' (' || s.nickname || ')' ELSE '' END`;
}

function mapRunRow(r: Record<string, unknown>): RunListItem {
  return {
    id: Number(r.id),
    started_at: text(r.started_at),
    title: textOrNull(r.title),
    distance_m: Number(r.distance_m),
    duration_s: Number(r.duration_s),
    avg_pace_s_per_km: r.avg_pace_s_per_km == null ? null : Number(r.avg_pace_s_per_km),
    is_race: Number(r.is_race),
    tags: [],
    source: text(r.source),
    shoe_label: textOrNull(r.shoe_label),
  };
}

/** Fill in the tag list for a page of runs (one query for the whole page). */
async function withTags<T extends RunListItem>(db: D1Database, rows: T[]): Promise<T[]> {
  const byRun = await tagsForRuns(
    db,
    rows.map((r) => r.id),
  );
  for (const row of rows) row.tags = byRun.get(row.id) ?? [];
  return rows;
}

/** Every run, lean columns only - small enough to bucket in JS. */
export async function leanRuns(db: D1Database): Promise<LeanRun[]> {
  if (isMockMode()) return mock.leanRuns();
  const rows = await queryAll<Record<string, unknown>>(
    db,
    "SELECT id, started_at, distance_m, duration_s, is_race, shoe_id FROM runs ORDER BY started_at",
  );
  return rows.map((r) => ({
    id: Number(r.id),
    started_at: text(r.started_at),
    distance_m: Number(r.distance_m),
    duration_s: Number(r.duration_s),
    is_race: Number(r.is_race),
    shoe_id: r.shoe_id == null ? null : Number(r.shoe_id),
  }));
}

export async function recentRuns(db: D1Database, limit = 8): Promise<RunListItem[]> {
  if (isMockMode()) return mock.recentRuns(limit);
  const rows = await queryAll<Record<string, unknown>>(
    db,
    `SELECT v.id, v.started_at, v.title, v.distance_m, v.duration_s,
			v.avg_pace_s_per_km, v.is_race, v.source, ${shoeLabelExpr()} AS shoe_label
		FROM v_runs v LEFT JOIN shoes s ON s.id = v.shoe_id
		ORDER BY v.started_at DESC LIMIT ?`,
    limit,
  );
  return withTags(db, rows.map(mapRunRow));
}

export interface RunFilters {
  year?: number;
  shoeId?: number;
  raceOnly?: boolean;
  /** Tag name to require, e.g. `treadmill`. */
  tag?: string;
  source?: string;
  limit: number;
  offset: number;
}

export async function listRuns(
  db: D1Database,
  f: RunFilters,
): Promise<{ runs: RunListItem[]; total: number }> {
  if (isMockMode()) return mock.listRuns(f);
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (f.year) {
    where.push(`strftime('%Y', v.started_at) = ?`);
    args.push(String(f.year));
  }
  if (f.shoeId) {
    where.push("v.shoe_id = ?");
    args.push(f.shoeId);
  }
  if (f.raceOnly) where.push("v.is_race = 1");
  if (f.tag) {
    where.push(
      `v.id IN (SELECT rt.run_id FROM run_tags rt JOIN tags t ON t.id = rt.tag_id WHERE t.name = ?)`,
    );
    args.push(f.tag);
  }
  if (f.source) {
    where.push("v.source = ?");
    args.push(f.source);
  }
  const cond = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const count = await queryFirst<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM v_runs v ${cond}`,
    ...args,
  );
  const rows = await queryAll<Record<string, unknown>>(
    db,
    `SELECT v.id, v.started_at, v.title, v.distance_m, v.duration_s,
			v.avg_pace_s_per_km, v.is_race, v.source, ${shoeLabelExpr()} AS shoe_label
		FROM v_runs v LEFT JOIN shoes s ON s.id = v.shoe_id
		${cond} ORDER BY v.started_at DESC LIMIT ? OFFSET ?`,
    ...args,
    f.limit,
    f.offset,
  );
  return { runs: await withTags(db, rows.map(mapRunRow)), total: Number(count?.n ?? 0) };
}

export async function runYears(db: D1Database): Promise<number[]> {
  if (isMockMode()) return mock.runYears();
  const rows = await queryAll<{ y: number }>(
    db,
    `SELECT DISTINCT CAST(strftime('%Y', started_at) AS INTEGER) AS y FROM runs ORDER BY y DESC`,
  );
  return rows.map((r) => Number(r.y));
}

export async function runSources(db: D1Database): Promise<string[]> {
  if (isMockMode()) return mock.runSources();
  const rows = await queryAll<Record<string, unknown>>(
    db,
    "SELECT DISTINCT source FROM runs ORDER BY source",
  );
  return rows.map((r) => text(r.source));
}

export async function runById(db: D1Database, id: number): Promise<RunDetail | null> {
  if (isMockMode()) return mock.runById(id);
  const rows = await queryAll<Record<string, unknown>>(
    db,
    `SELECT v.id, v.started_at, v.title, v.distance_m, v.duration_s,
			v.avg_pace_s_per_km, v.is_race, v.source, v.external_id, v.notes,
			v.splits, v.created_at, v.shoe_id,
			(SELECT shoe_source FROM runs WHERE id = v.id) AS shoe_source,
			${shoeLabelExpr()} AS shoe_label
		FROM v_runs v LEFT JOIN shoes s ON s.id = v.shoe_id WHERE v.id = ?`,
    id,
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  const base = mapRunRow(r);
  const [tagMap, prev, next] = await Promise.all([
    tagsForRuns(db, [id]),
    queryFirst<{ id: number }>(
      db,
      "SELECT id FROM runs WHERE started_at < ? ORDER BY started_at DESC LIMIT 1",
      base.started_at,
    ),
    queryFirst<{ id: number }>(
      db,
      "SELECT id FROM runs WHERE started_at > ? ORDER BY started_at ASC LIMIT 1",
      base.started_at,
    ),
  ]);
  base.tags = tagMap.get(id) ?? [];

  let splits: StoredSplit[] | null = null;
  if (r.splits != null) {
    const parsed = JSON.parse(text(r.splits));
    if (Array.isArray(parsed)) {
      splits = parsed
        .map((x) => ({ km: Number(x.km), time_s: Number(x.time_s) }))
        .filter((x) => Number.isFinite(x.km) && Number.isFinite(x.time_s));
    }
  }

  return {
    ...base,
    notes: textOrNull(r.notes),
    external_id: textOrNull(r.external_id),
    shoe_id: r.shoe_id == null ? null : Number(r.shoe_id),
    shoe_source: textOrNull(r.shoe_source) ?? "none",
    splits,
    created_at: text(r.created_at),
    prev_id: prev ? Number(prev.id) : null,
    next_id: next ? Number(next.id) : null,
  };
}

/** Read one run's GPX for the detail page. */
export async function runGpx(db: D1Database, id: number): Promise<string | null> {
  if (isMockMode()) return mock.runGpx(id);
  const row = await queryFirst<Record<string, unknown>>(
    db,
    "SELECT gpx FROM runs WHERE id = ?",
    id,
  );
  if (row == null || row.gpx == null) return null;
  return text(row.gpx);
}

export async function currentPbs(db: D1Database): Promise<CurrentPb[]> {
  if (isMockMode()) return mock.currentPbs();
  const rows = await queryAll<Record<string, unknown>>(
    db,
    `SELECT id, distance_m, label, time_s, achieved_on, run_id, notes, source
     FROM personal_bests b
     WHERE time_s = (
       SELECT MIN(time_s) FROM personal_bests WHERE distance_m = b.distance_m
     )
     ORDER BY distance_m`,
  );
  return pickCurrentPbs(
    rows.map((r) => mapPb(r, pbSource(r))).filter((r) => !HIDDEN_PB_DISTANCES.has(r.distance_m)),
  );
}

export async function pbHistory(db: D1Database): Promise<CurrentPb[]> {
  if (isMockMode()) return mock.pbHistory();
  const rows = await queryAll<Record<string, unknown>>(
    db,
    `SELECT id, distance_m, label, time_s, achieved_on, run_id, notes, source
     FROM personal_bests ORDER BY distance_m, achieved_on`,
  );
  const all = rows
    .map((r) => mapPb(r, pbSource(r)))
    .filter((r) => !HIDDEN_PB_DISTANCES.has(r.distance_m));
  return mergePbHistory(
    all.filter((r) => r.source === "manual"),
    all.filter((r) => r.source === "auto"),
  );
}

function pbSource(r: Record<string, unknown>): CurrentPb["source"] {
  return text(r.source) === "auto" ? "auto" : "manual";
}

function mapPb(r: Record<string, unknown>, source: CurrentPb["source"]): CurrentPb {
  return {
    id: Number(r.id),
    distance_m: Number(r.distance_m),
    label: text(r.label),
    time_s: Number(r.time_s),
    achieved_on: text(r.achieved_on),
    run_id: r.run_id == null ? null : Number(r.run_id),
    notes: textOrNull(r.notes),
    source,
  };
}

export async function shoes(db: D1Database): Promise<Shoe[]> {
  if (isMockMode()) return mock.shoes();
  const rows = await queryAll<Record<string, unknown>>(
    db,
    "SELECT id, brand, model, nickname, purchased_on, retired_on, is_default, target_km, notes FROM shoes ORDER BY retired_on IS NOT NULL, id",
  );
  return rows.map((r) => ({
    id: Number(r.id),
    brand: text(r.brand),
    model: text(r.model),
    nickname: textOrNull(r.nickname),
    purchased_on: textOrNull(r.purchased_on),
    retired_on: textOrNull(r.retired_on),
    is_default: Number(r.is_default ?? 0),
    target_km: r.target_km == null ? null : Number(r.target_km),
    notes: textOrNull(r.notes),
  }));
}

export async function shoeMileage(db: D1Database): Promise<ShoeMileage[]> {
  if (isMockMode()) return mock.shoeMileage();
  const rows = await queryAll<Record<string, unknown>>(
    db,
    `SELECT m.id, m.brand, m.model, m.nickname, m.retired_on, m.runs, m.total_km,
			(SELECT MAX(r.started_at) FROM runs r WHERE r.shoe_id = m.id) AS last_used
		FROM v_shoe_mileage m
		ORDER BY m.retired_on IS NOT NULL, m.total_km DESC`,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    brand: text(r.brand),
    model: text(r.model),
    nickname: textOrNull(r.nickname),
    retired_on: textOrNull(r.retired_on),
    runs: Number(r.runs),
    total_km: Number(r.total_km),
    last_used: textOrNull(r.last_used),
  }));
}
