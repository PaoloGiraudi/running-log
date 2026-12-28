// Deterministic mock data for local dev. When dev mode is on and MOCK_DATA=1,
// queries.ts serves these results instead of hitting any database, so
// `pnpm dev` renders every page with realistic data and needs no database
// credentials and no extra services.
//
// The dataset is generated once per server process relative to "today", so the
// overview charts (this week / month / year) always have data. A seeded PRNG
// keeps the dataset stable across reloads within the same process.

import type {
  CurrentPb,
  LeanRun,
  ManualRunInput,
  PbCreate,
  PbEdit,
  RunDetail,
  RunEdit,
  RunListItem,
  Shoe,
  ShoeCreate,
  ShoeEdit,
  ShoeMileage,
  StoredSplit,
  TagCount,
} from "#lib/types.js";
import { vincentyM } from "#lib/runmath.js";

const DAY = 86400000;
const START_BACK_DAYS = 1080; // ~3 years of history

// --- seeded PRNG (mulberry32) --------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- data shapes ---------------------------------------------------------------

interface MockShoe extends Shoe {
  created_at: string;
}

interface MockRun extends LeanRun {
  title: string | null;
  source: string;
  external_id: string | null;
  tags: string[];
  notes: string | null;
  avg_pace_s_per_km: number | null;
  created_at: string;
  updated_at: string;
  gpxKind?: "track" | "hill"; // interval sessions get a patterned GPX
  splits?: StoredSplit[] | null; // hand-entered cumulative markers
  shoe_source?: string; // 'ingest' for generated runs, 'manual' for logged ones
}

interface MockPb extends CurrentPb {
  created_at: string;
}

interface Data {
  shoes: MockShoe[];
  runs: MockRun[];
  pbs: MockPb[];
}

export interface MockRunFilters {
  year?: number;
  shoeId?: number;
  raceOnly?: boolean;
  tag?: string;
  source?: string;
  limit: number;
  offset: number;
}

// --- dataset generation ----------------------------------------------------------

// Synthetic origin for generated loops; these coordinates and routes are not a
// real place.
const GPS_BASE = { lat: 0, lon: 0 };
const NOTES_POOL = [
  "legs felt heavy",
  "foggy morning",
  "HR zone 2 all the way",
  "windy on the lake loop",
  "great weather, negative splits",
];
const EASY_TITLES = ["Easy run", "Morning run", "Evening run", "Recovery run", "Steady run"];

function build(): Data {
  const rand = mulberry32(0x5217);
  const nowMs = Date.now();
  const todayUtc = Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate(),
  );
  const startMs = todayUtc - START_BACK_DAYS * DAY;

  const shoes: MockShoe[] = [
    {
      id: 1,
      brand: "Example",
      model: "Daily Trainer",
      nickname: null,
      purchased_on: "2025-01-06",
      retired_on: null,
      is_default: 1,
      target_km: null,
      notes: "demo daily trainer",
      created_at: "2025-01-06T00:00:00.000Z",
    },
    {
      id: 2,
      brand: "Example",
      model: "Race Flat",
      nickname: "racer",
      purchased_on: "2025-04-02",
      retired_on: null,
      is_default: 0,
      target_km: 500,
      notes: null,
      created_at: "2025-04-02T00:00:00.000Z",
    },
    {
      id: 3,
      brand: "Sample",
      model: "Retired Pair",
      nickname: null,
      purchased_on: "2024-02-01",
      retired_on: "2025-12-15",
      is_default: 0,
      target_km: null,
      notes: "demo retired pair",
      created_at: "2024-02-01T00:00:00.000Z",
    },
    {
      id: 4,
      brand: "Sample",
      model: "Long Run Shoe",
      nickname: null,
      purchased_on: "2025-09-01",
      retired_on: null,
      is_default: 0,
      target_km: null,
      notes: null,
      created_at: "2025-09-01T00:00:00.000Z",
    },
  ];

  interface Draft {
    started_ms: number;
    distance_m: number;
    duration_s: number;
    title: string | null;
    source: string;
    is_race: number;
    shoe_id: number | null;
    external_id: string | null;
    notes: string | null;
    gpxKind?: "track" | "hill";
    tags: string[];
  }

  const drafts: Draft[] = [];

  function dateStr(daysAgo: number): string {
    return new Date(todayUtc - daysAgo * DAY).toISOString().slice(0, 10);
  }

  function daysAgoOf(ts: number): number {
    return Math.round((todayUtc - ts) / DAY);
  }

  // 07:00 or 18:00 local-ish; "today" is pinned a couple of hours in the past so
  // it never lands in the future.
  function runTime(daysAgo: number): number {
    if (daysAgo === 0) return nowMs - 2 * 3600e3;
    const base = todayUtc - daysAgo * DAY;
    return base + (rand() < 0.5 ? 7 : 18) * 3600e3 + Math.floor(rand() * 30) * 60e3;
  }

  function pushDraft(
    started_ms: number,
    distance_m: number,
    pace_s: number,
    title: string | null,
    source: string,
    is_race: number,
    shoe_id: number | null,
    notes: string | null,
    gpxKind?: "track" | "hill",
    tags: string[] = [],
  ): void {
    drafts.push({
      started_ms,
      distance_m,
      duration_s: Math.round((distance_m / 1000) * pace_s),
      title,
      source,
      is_race,
      shoe_id,
      external_id: null,
      notes,
      gpxKind,
      tags,
    });
  }

  function pickShoe(ts: number): number | null {
    if (rand() < 0.08) return null; // occasional shoe-less run
    const active = shoes.filter((s) => s.retired_on == null || Date.parse(s.retired_on) >= ts);
    if (active.length === 0) return 1;
    const weights = active.map((s) => ({
      s,
      w: s.id === 1 ? 4 : s.id === 2 ? 3 : s.id === 3 ? 2 : 1,
    }));
    const total = weights.reduce((sum, x) => sum + x.w, 0);
    let r = rand() * total;
    for (const { s, w } of weights) {
      r -= w;
      if (r <= 0) return s.id;
    }
    return weights[weights.length - 1].s.id;
  }

  function sourceFor(daysAgo: number, distance_m: number): string {
    if (distance_m < 7000 && rand() < 0.12) return "manual";
    if (daysAgo <= 60 && rand() < 0.45) return "fitotrack";
    if (rand() < 0.05) return "manual";
    return "gpx";
  }

  function titleFor(distance_m: number, pace_s: number): string {
    if (distance_m >= 18000) return "Long run";
    if (pace_s <= 315) return "Tempo";
    return EASY_TITLES[Math.floor(rand() * EASY_TITLES.length)];
  }

  function pickNotes(): string {
    return NOTES_POOL[Math.floor(rand() * NOTES_POOL.length)];
  }

  // A handful of runs inside the current week so the default "this week" /
  // "this month" views render immediately.
  const recentPlans = [
    { daysAgo: 0, dist: 6500, pace: 345, title: "Easy run", tags: [] as string[] },
    { daysAgo: 2, dist: 10000, pace: 302, title: "Tempo", tags: [] },
    { daysAgo: 4, dist: 8000, pace: 352, title: "Morning run", tags: ["treadmill"] },
    { daysAgo: 5, dist: 16000, pace: 362, title: "Long run", tags: [] },
  ];
  for (const p of recentPlans) {
    const ts = runTime(p.daysAgo);
    pushDraft(
      ts,
      p.dist,
      p.pace,
      p.title,
      sourceFor(p.daysAgo, p.dist),
      0,
      pickShoe(ts),
      null,
      undefined,
      p.tags,
    );
  }

  // Interval sessions this week so the run detail interval panel renders in
  // dev: track-style reps with standing rests (recording gaps) plus hill
  // sprints with walk-down recoveries (continuous movement).
  const intervalPlans: { daysAgo: number; title: string; kind: "track" | "hill"; notes: string }[] =
    [
      { daysAgo: 1, title: "Track intervals", kind: "track", notes: "6 x 400m" },
      { daysAgo: 4, title: "Hill sprints", kind: "hill", notes: "8 x 40s uphill, walk down" },
    ];
  for (const p of intervalPlans) {
    const stats = intervalPlanStats(p.kind);
    const ts = runTime(p.daysAgo);
    pushDraft(
      ts,
      stats.distanceM,
      (stats.movingS * 1000) / stats.distanceM,
      p.title,
      "fitotrack",
      0,
      pickShoe(ts),
      p.notes,
      p.kind,
      ["intervals"],
    );
  }

  // Historical filler going back ~3 years, ~3-4 runs a week.
  let cursor = todayUtc - 8 * DAY;
  while (cursor > startMs) {
    const gap = rand() < 0.15 ? 0 : 1 + Math.floor(rand() * 3);
    cursor -= gap * DAY;
    if (cursor < startMs) break;

    const r = rand();
    let distance_m: number;
    let pace_s: number;
    if (r < 0.42) {
      distance_m = 5000 + Math.floor(rand() * 4000);
      pace_s = 328 + Math.floor(rand() * 45);
    } else if (r < 0.72) {
      distance_m = 9000 + Math.floor(rand() * 4000);
      pace_s = 322 + Math.floor(rand() * 38);
    } else if (r < 0.9) {
      distance_m = 13000 + Math.floor(rand() * 5000);
      pace_s = 336 + Math.floor(rand() * 40);
    } else {
      distance_m = 18000 + Math.floor(rand() * 9000);
      pace_s = 348 + Math.floor(rand() * 48);
    }

    const ts = cursor + (rand() < 0.5 ? 7 : 18) * 3600e3 + Math.floor(rand() * 30) * 60e3;
    pushDraft(
      ts,
      distance_m,
      pace_s,
      titleFor(distance_m, pace_s),
      sourceFor(daysAgoOf(ts), distance_m),
      0,
      pickShoe(ts),
      rand() < 0.08 ? pickNotes() : null,
      undefined,
      rand() < 0.12 ? ["treadmill"] : [],
    );
  }

  // Race days, linked later to the PB history.
  const races = [
    { daysAgo: 700, dist: 5000, pace: 300, title: "5k race" },
    { daysAgo: 380, dist: 10000, pace: 315, title: "10k race" },
    { daysAgo: 240, dist: 21097, pace: 341, title: "half marathon race" },
    { daysAgo: 120, dist: 42195, pace: 362, title: "marathon race" },
  ];
  for (const rc of races) {
    const ts = runTime(rc.daysAgo);
    pushDraft(ts, rc.dist, rc.pace, rc.title, "gpx", 1, 2, rc.title);
  }

  drafts.sort((a, b) => a.started_ms - b.started_ms);
  const runs: MockRun[] = drafts.map((d, i) => {
    const started_at = new Date(d.started_ms).toISOString();
    return {
      id: i + 1,
      started_at,
      distance_m: d.distance_m,
      duration_s: d.duration_s,
      is_race: d.is_race,
      shoe_id: d.shoe_id,
      title: d.title,
      source: d.source,
      external_id: d.external_id,
      tags: d.tags,
      notes: d.notes,
      avg_pace_s_per_km: Math.round(((d.duration_s * 1000) / d.distance_m) * 10) / 10,
      created_at: started_at,
      updated_at: started_at,
      gpxKind: d.gpxKind,
    };
  });

  // PB history per distance, each with an older entry and the current best
  // linked to the matching race run.
  const pbDefs: {
    dist: number;
    label: string;
    entries: { ago: number; time_s: number; run?: boolean }[];
  }[] = [
    {
      dist: 5000,
      label: "5k",
      entries: [
        { ago: 780, time_s: 1620 },
        { ago: 700, time_s: 1500, run: true },
      ],
    },
    {
      dist: 10000,
      label: "10k",
      entries: [
        { ago: 500, time_s: 3600 },
        { ago: 380, time_s: 3150, run: true },
      ],
    },
    {
      dist: 21097,
      label: "half marathon",
      entries: [
        { ago: 300, time_s: 8100 },
        { ago: 240, time_s: 7200, run: true },
      ],
    },
    {
      dist: 42195,
      label: "marathon",
      entries: [
        { ago: 150, time_s: 16800 },
        { ago: 120, time_s: 15300, run: true },
      ],
    },
  ];
  const pbs: MockPb[] = [];
  let pbId = 1;
  for (const def of pbDefs) {
    for (const e of def.entries) {
      const race = e.run
        ? runs.find((r) => r.is_race === 1 && r.distance_m === def.dist)
        : undefined;
      const achieved_on = dateStr(e.ago);
      pbs.push({
        id: pbId++,
        distance_m: def.dist,
        label: def.label,
        time_s: e.time_s,
        achieved_on,
        run_id: race?.id ?? null,
        notes: null,
        source: "manual",
        created_at: achieved_on,
      });
    }
  }

  return { shoes, runs, pbs };
}

let cache: Data | null = null;
function data(): Data {
  if (!cache) cache = build();
  return cache;
}

function shoeLabel(s: MockShoe): string {
  return `${s.brand} ${s.model}${s.nickname ? ` (${s.nickname})` : ""}`;
}

function shoeLabels(): Map<number, string> {
  return new Map(data().shoes.map((s) => [s.id, shoeLabel(s)]));
}

function toListItem(r: MockRun, label: Map<number, string>): RunListItem {
  return {
    id: r.id,
    started_at: r.started_at,
    title: r.title,
    distance_m: r.distance_m,
    duration_s: r.duration_s,
    avg_pace_s_per_km: r.avg_pace_s_per_km,
    is_race: r.is_race,
    tags: r.tags,
    source: r.source,
    shoe_label: r.shoe_id == null ? null : (label.get(r.shoe_id) ?? null),
  };
}

function toPb(p: MockPb): CurrentPb {
  return {
    id: p.id,
    distance_m: p.distance_m,
    label: p.label,
    time_s: p.time_s,
    achieved_on: p.achieved_on,
    run_id: p.run_id,
    notes: p.notes,
    source: p.source,
  };
}

function escapeXml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case "'":
        return "&apos;";
      default:
        return "&quot;";
    }
  });
}

// --- GPX generation -------------------------------------------------------------

const gpxCache = new Map<number, string | null>();

interface PathPoint {
  lat: number;
  lon: number;
  ele: number;
}

interface LoopPath {
  pts: PathPoint[];
  cum: number[]; // cumulative meters at each point
  totalLen: number;
}

/** A smooth, slightly-lobed closed loop around GPS_BASE with `distanceM` length. */
function loopPath(distanceM: number, seed: () => number): LoopPath {
  const n = Math.max(30, Math.round(distanceM / 30));
  const R = distanceM / (2 * Math.PI) / 1000; // km radius guess
  const aspect = 0.8 + seed() * 0.4;

  const raw: PathPoint[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    const r = R * (1 + (seed() - 0.5) * 0.05);
    raw.push({
      lat: GPS_BASE.lat + r * Math.cos(a) * 0.9,
      lon: GPS_BASE.lon + r * Math.sin(a) * aspect,
      ele: 20 + 10 * Math.sin(3 * a) + (seed() - 0.5) * 4,
    });
  }

  const len = raw.reduce(
    (sum, p, i) => (i === 0 ? 0 : sum + vincentyM(raw[i - 1].lat, raw[i - 1].lon, p.lat, p.lon)),
    0,
  );
  const scale = distanceM / len;
  const pts = raw.map((p) => ({
    lat: GPS_BASE.lat + (p.lat - GPS_BASE.lat) * scale,
    lon: GPS_BASE.lon + (p.lon - GPS_BASE.lon) * scale,
    ele: p.ele,
  }));

  const cum: number[] = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) acc += vincentyM(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
    cum.push(acc);
  }
  return { pts, cum, totalLen: cum[cum.length - 1] || 1 };
}

/** Position along the loop at `distM` meters, wrapping and interpolating. */
function posAt(path: LoopPath, distM: number): PathPoint {
  const d = ((distM % path.totalLen) + path.totalLen) % path.totalLen;
  for (let i = 1; i < path.pts.length; i++) {
    if (path.cum[i] >= d) {
      const a = path.pts[i - 1];
      const b = path.pts[i];
      const f = (d - path.cum[i - 1]) / Math.max(path.cum[i] - path.cum[i - 1], 1e-9);
      return {
        lat: a.lat + (b.lat - a.lat) * f,
        lon: a.lon + (b.lon - a.lon) * f,
        ele: a.ele + (b.ele - a.ele) * f,
      };
    }
  }
  return path.pts[path.pts.length - 1];
}

function trkptXml(p: PathPoint, tMs: number): string {
  return `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><ele>${p.ele.toFixed(1)}</ele><time>${new Date(tMs).toISOString()}</time></trkpt>`;
}

function gpxDoc(run: MockRun, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="running-log-mock" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${escapeXml(run.title ?? "")}</name>
    <trkseg>
    ${body}
    </trkseg>
  </trk>
</gpx>`;
}

// A steady-paced loop: the run detail page renders a map and per-km splits
// that match the run.
function buildGpx(run: MockRun): string {
  const startMs = Date.parse(run.started_at);
  const durationMs = run.duration_s * 1000;
  const path = loopPath(run.distance_m, mulberry32(run.id * 7919 + 31));
  const body = path.pts
    .map((p, i) => trkptXml(p, startMs + (path.cum[i] / path.totalLen) * durationMs))
    .join("\n    ");
  return gpxDoc(run, body);
}

// --- interval session GPX ---------------------------------------------------------

interface IntervalLeg {
  durS: number;
  speedMs: number; // m/s; 0 for gap legs
  cadenceS: number; // point spacing in s; 0 for gap legs
  gap?: boolean; // standing rest: time advances, nothing is logged
}

// Track-style: 6 x ~400m reps at ~4.5 m/s with 2 min standing rests. Rests
// are recording gaps - FitoTrack logs no trackpoints while stationary - so
// detection must treat them as recovery.
function trackLegs(): IntervalLeg[] {
  const legs: IntervalLeg[] = [{ durS: 300, speedMs: 2.6, cadenceS: 3 }];
  for (let i = 0; i < 6; i++) {
    legs.push({ durS: 88, speedMs: 4.5, cadenceS: 2 });
    if (i < 5) legs.push({ durS: 120, speedMs: 0, cadenceS: 0, gap: true });
  }
  legs.push({ durS: 300, speedMs: 2.4, cadenceS: 3 });
  return legs;
}

// Hill sprints: 8 x 40s uphill at ~4.3 m/s with walk-down recoveries. The
// recoveries are continuous movement (walking back down), not recording
// gaps, so detection must accept them as slow moving rests.
function hillLegs(): IntervalLeg[] {
  const legs: IntervalLeg[] = [{ durS: 275, speedMs: 2.6, cadenceS: 3 }];
  for (let i = 0; i < 8; i++) {
    legs.push({ durS: 40, speedMs: 4.3, cadenceS: 2 });
    if (i < 7) legs.push({ durS: 140, speedMs: 1.5, cadenceS: 3 });
  }
  legs.push({ durS: 240, speedMs: 2.4, cadenceS: 3 });
  return legs;
}

function intervalLegs(kind: "track" | "hill" = "track"): IntervalLeg[] {
  return kind === "hill" ? hillLegs() : trackLegs();
}

/** Totals a run recorded with this plan would store (distance, moving time). */
function intervalPlanStats(kind: "track" | "hill" = "track"): {
  distanceM: number;
  movingS: number;
} {
  let distanceM = 0;
  let movingS = 0;
  for (const l of intervalLegs(kind)) {
    distanceM += l.durS * l.speedMs;
    if (!l.gap) movingS += l.durS;
  }
  return { distanceM: Math.round(distanceM), movingS };
}

/** Walk the loop at the plan's varying speeds; gap legs jump the clock only. */
function buildIntervalGpx(run: MockRun): string {
  const legs = intervalLegs(run.gpxKind);
  const stats = intervalPlanStats(run.gpxKind);
  const path = loopPath(stats.distanceM, mulberry32(run.id * 6151 + 17));
  const startMs = Date.parse(run.started_at);
  const out: PathPoint[] = [];
  const times: number[] = [];
  let t = startMs;
  let dist = 0;
  out.push(posAt(path, 0));
  times.push(t);
  for (const leg of legs) {
    if (leg.gap) {
      t += leg.durS * 1000;
      continue;
    }
    let elapsed = 0;
    while (elapsed < leg.durS) {
      const dt = Math.min(leg.cadenceS, leg.durS - elapsed);
      dist += leg.speedMs * dt;
      t += dt * 1000;
      elapsed += dt;
      out.push(posAt(path, dist));
      times.push(t);
    }
  }
  const body = out.map((p, i) => trkptXml(p, times[i])).join("\n    ");
  return gpxDoc(run, body);
}

// --- query surface (mirrors queries.ts) ------------------------------------------

export async function leanRuns(): Promise<LeanRun[]> {
  const d = data();
  return d.runs.map((r) => ({
    id: r.id,
    started_at: r.started_at,
    distance_m: r.distance_m,
    duration_s: r.duration_s,
    is_race: r.is_race,
    shoe_id: r.shoe_id,
  }));
}

export async function recentRuns(limit = 8): Promise<RunListItem[]> {
  const d = data();
  const label = shoeLabels();
  return [...d.runs]
    .sort((a, b) => b.started_at.localeCompare(a.started_at))
    .slice(0, limit)
    .map((r) => toListItem(r, label));
}

export async function listRuns(f: MockRunFilters): Promise<{ runs: RunListItem[]; total: number }> {
  const d = data();
  const label = shoeLabels();
  let sel = [...d.runs];
  if (f.year) sel = sel.filter((r) => new Date(r.started_at).getUTCFullYear() === f.year);
  if (f.shoeId) sel = sel.filter((r) => r.shoe_id === f.shoeId);
  if (f.raceOnly) sel = sel.filter((r) => r.is_race === 1);
  if (f.tag) sel = sel.filter((r) => r.tags.includes(f.tag as string));
  if (f.source) sel = sel.filter((r) => r.source === f.source);
  sel.sort((a, b) => b.started_at.localeCompare(a.started_at));
  return {
    runs: sel.slice(f.offset, f.offset + f.limit).map((r) => toListItem(r, label)),
    total: sel.length,
  };
}

export async function runYears(): Promise<number[]> {
  const d = data();
  return [...new Set(d.runs.map((r) => new Date(r.started_at).getUTCFullYear()))].sort(
    (a, b) => b - a,
  );
}

export async function runSources(): Promise<string[]> {
  const d = data();
  return [...new Set(d.runs.map((r) => r.source))].sort();
}

export async function runById(id: number): Promise<RunDetail | null> {
  const d = data();
  const run = d.runs.find((r) => r.id === id);
  if (!run) return null;
  const sorted = [...d.runs].sort((a, b) => a.started_at.localeCompare(b.started_at));
  const idx = sorted.findIndex((r) => r.id === id);
  return {
    ...toListItem(run, shoeLabels()),
    notes: run.notes,
    external_id: run.external_id,
    shoe_id: run.shoe_id,
    shoe_source: run.shoe_source ?? (run.shoe_id == null ? "none" : "ingest"),
    splits: run.splits ?? null,
    created_at: run.created_at,
    prev_id: idx > 0 ? sorted[idx - 1].id : null,
    next_id: idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1].id : null,
  };
}

export async function tagsForRuns(runIds: number[]): Promise<Map<number, string[]>> {
  const byId = new Map(data().runs.map((r) => [r.id, r.tags]));
  const out = new Map<number, string[]>();
  for (const id of runIds) {
    const tags = byId.get(id);
    if (tags && tags.length > 0) out.set(id, [...tags]);
  }
  return out;
}

export async function allTags(): Promise<TagCount[]> {
  const counts = new Map<string, number>();
  for (const run of data().runs) {
    for (const tag of run.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, runs]) => ({ name, runs }))
    .sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name));
}

// In-memory edits so the run editor is usable with MOCK_DATA=1. The dataset is
// cached for the life of the dev-server process, so changes show immediately
// and reset on restart, which is exactly what UI work needs.

export async function setRunTags(runId: number, names: string[]): Promise<void> {
  const run = data().runs.find((r) => r.id === runId);
  if (!run) return;
  run.tags = [...names].sort();
}

export async function updateRun(id: number, edit: RunEdit): Promise<boolean> {
  const run = data().runs.find((r) => r.id === id);
  if (!run) return false;
  run.started_at = edit.started_at;
  run.duration_s = edit.duration_s;
  run.distance_m = edit.distance_m;
  // v_runs derives the pace from the stored numbers; mirror that here.
  run.avg_pace_s_per_km =
    edit.distance_m > 0 ? Math.round(((edit.duration_s * 1000) / edit.distance_m) * 10) / 10 : 0;
  run.title = edit.title;
  run.notes = edit.notes;
  run.is_race = edit.isRace ? 1 : 0;
  run.shoe_id = edit.shoeId;
  run.updated_at = new Date().toISOString();
  run.tags = [...edit.tags].sort();
  return true;
}

export async function createManualRun(input: ManualRunInput): Promise<number> {
  const d = data();
  const id = Math.max(0, ...d.runs.map((r) => r.id)) + 1;
  d.runs.push({
    id,
    started_at: input.started_at,
    distance_m: input.distance_m,
    duration_s: input.duration_s,
    is_race: input.isRace ? 1 : 0,
    shoe_id: input.shoeId,
    title: input.title,
    source: "manual",
    external_id: null,
    tags: [...input.tags].sort(),
    notes: input.notes,
    avg_pace_s_per_km: Math.round(((input.duration_s * 1000) / input.distance_m) * 10) / 10,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    splits: input.splits,
    shoe_source: "manual",
  });
  return id;
}

export async function runGpx(id: number): Promise<string | null> {
  const run = data().runs.find((r) => r.id === id);
  if (!run) return null;
  if (!gpxCache.has(id)) {
    const hasGps = run.source !== "manual";
    if (!hasGps) gpxCache.set(id, null);
    else if (run.gpxKind === "track" || run.gpxKind === "hill")
      gpxCache.set(id, buildIntervalGpx(run));
    else gpxCache.set(id, buildGpx(run));
  }
  return gpxCache.get(id) ?? null;
}

// --- write paths (mock mode) -------------------------------------------------
// Same contract as shoe-mutations.ts / pb-mutations.ts: edits live in memory
// and reset when the dev server restarts.

export async function createShoe(input: ShoeCreate): Promise<number> {
  const d = data();
  const id = Math.max(0, ...d.shoes.map((s) => s.id)) + 1;
  if (input.is_default) {
    for (const shoe of d.shoes) shoe.is_default = 0;
  }
  d.shoes.push({
    id,
    brand: input.brand,
    model: input.model,
    nickname: input.nickname,
    purchased_on: input.purchased_on,
    retired_on: null,
    is_default: input.is_default ? 1 : 0,
    target_km: input.target_km,
    notes: input.notes,
    created_at: new Date().toISOString(),
  });
  return id;
}

export async function updateShoe(id: number, edit: ShoeEdit): Promise<boolean> {
  const d = data();
  const shoe = d.shoes.find((s) => s.id === id);
  if (!shoe) return false;
  const isDefault = edit.is_default && !edit.retired_on ? 1 : 0;
  if (isDefault) {
    for (const other of d.shoes) other.is_default = 0;
  }
  shoe.brand = edit.brand;
  shoe.model = edit.model;
  shoe.nickname = edit.nickname;
  shoe.purchased_on = edit.purchased_on;
  shoe.retired_on = edit.retired_on;
  shoe.is_default = isDefault;
  shoe.target_km = edit.target_km;
  shoe.notes = edit.notes;
  return true;
}

export async function createPb(input: PbCreate): Promise<number> {
  const d = data();
  const id = Math.max(0, ...d.pbs.map((p) => p.id)) + 1;
  d.pbs.push({
    id,
    distance_m: input.distance_m,
    label: input.label,
    time_s: input.time_s,
    achieved_on: input.achieved_on,
    run_id: null,
    notes: input.notes,
    source: "manual",
    created_at: new Date().toISOString(),
  });
  return id;
}

export async function updatePb(id: number, edit: PbEdit): Promise<boolean> {
  const pb = data().pbs.find((p) => p.id === id);
  if (!pb) return false;
  pb.distance_m = edit.distance_m;
  pb.label = edit.label;
  pb.time_s = edit.time_s;
  pb.achieved_on = edit.achieved_on;
  pb.notes = edit.notes;
  return true;
}

export async function currentPbs(): Promise<CurrentPb[]> {
  const d = data();
  const best = new Map<number, MockPb>();
  for (const p of d.pbs) {
    const cur = best.get(p.distance_m);
    if (!cur || p.time_s < cur.time_s) best.set(p.distance_m, p);
  }
  return [...best.values()].sort((a, b) => a.distance_m - b.distance_m).map(toPb);
}

export async function pbHistory(): Promise<CurrentPb[]> {
  const d = data();
  return [...d.pbs]
    .sort((a, b) => a.distance_m - b.distance_m || a.achieved_on.localeCompare(b.achieved_on))
    .map(toPb);
}

export async function shoes(): Promise<Shoe[]> {
  const d = data();
  return [...d.shoes]
    .sort((a, b) => Number(a.retired_on != null) - Number(b.retired_on != null) || a.id - b.id)
    .map((s) => ({
      id: s.id,
      brand: s.brand,
      model: s.model,
      nickname: s.nickname,
      purchased_on: s.purchased_on,
      retired_on: s.retired_on,
      is_default: s.is_default,
      target_km: s.target_km,
      notes: s.notes,
    }));
}

export async function shoeMileage(): Promise<ShoeMileage[]> {
  const d = data();
  return d.shoes
    .map((s) => {
      const rs = d.runs.filter((r) => r.shoe_id === s.id);
      const last_used = rs.length ? rs.map((r) => r.started_at).sort()[rs.length - 1] : null;
      return {
        id: s.id,
        brand: s.brand,
        model: s.model,
        nickname: s.nickname,
        retired_on: s.retired_on,
        runs: rs.length,
        total_km: Math.round((rs.reduce((sum, r) => sum + r.distance_m, 0) / 1000) * 100) / 100,
        last_used,
      };
    })
    .sort(
      (a, b) =>
        Number(a.retired_on != null) - Number(b.retired_on != null) || b.total_km - a.total_km,
    );
}
