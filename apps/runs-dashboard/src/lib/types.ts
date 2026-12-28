// Row shapes mirrored from migrations/0002_runs.sql and its views.

export interface LeanRun {
  id: number;
  started_at: string; // ISO-8601 UTC
  distance_m: number;
  duration_s: number;
  is_race: number; // 0/1
  shoe_id: number | null;
}

export interface RunListItem {
  id: number;
  started_at: string;
  title: string | null;
  distance_m: number;
  duration_s: number;
  avg_pace_s_per_km: number | null;
  is_race: number;
  /** Tag names, alphabetical. Empty when none. */
  tags: string[];
  source: string;
  shoe_label: string | null;
}

export interface RunDetail extends RunListItem {
  notes: string | null;
  external_id: string | null;
  created_at: string;
  /** How shoe_id was decided: 'none' | 'ingest' | 'manual'. */
  shoe_source: string;
  shoe_id: number | null;
  /** Manually-entered split markers (manual/race runs): cumulative elapsed
   * time at each distance marker, index 0 = first marker. NULL means compute
   * from GPX (FitoTrack runs) or show nothing. */
  splits: StoredSplit[] | null;
  prev_id: number | null;
  next_id: number | null;
}

/** A tag plus the number of runs carrying it (for filters and the editor). */
export interface TagCount {
  name: string;
  runs: number;
}

/** The editable fields of a run: its own numbers and clock, plus metadata. */
export interface RunEdit {
  /** ISO-8601 UTC; the form sends the owner's local wall time. */
  started_at: string;
  duration_s: number;
  distance_m: number;
  title: string | null;
  notes: string | null;
  isRace: boolean;
  /** null means "no shoe". A submitted shoe is a deliberate choice. */
  shoeId: number | null;
  tags: string[];
}

/** A run logged by hand because no GPX exists (treadmill, gym). */
export interface ManualRunInput {
  /** ISO-8601 UTC; converted from the owner's local wall time by the form. */
  started_at: string;
  duration_s: number;
  distance_m: number;
  title: string | null;
  isRace: boolean;
  shoeId: number | null;
  notes: string | null;
  /** Cumulative chip/treadmill splits, or null. */
  splits: StoredSplit[] | null;
  tags: string[];
}

/** One stored split marker: distance in km + cumulative elapsed seconds. */
export interface StoredSplit {
  km: number;
  time_s: number;
}

export interface Shoe {
  id: number;
  brand: string;
  model: string;
  nickname: string | null;
  purchased_on: string | null;
  retired_on: string | null;
  /** 1 = assigned to new ingest runs when they arrive without a shoe. */
  is_default: number;
  /** Per-pair mileage target in km; null uses settings.shoe_target_km. */
  target_km: number | null;
  notes: string | null;
}

/** Fields of a new pair joining the rotation (always active on creation). */
export interface ShoeCreate {
  brand: string;
  model: string;
  nickname: string | null;
  /** ISO-8601 date, nullable. */
  purchased_on: string | null;
  is_default: number;
  target_km: number | null;
  notes: string | null;
}

/** Editable fields of an existing pair; `retired_on` null = still in use. */
export interface ShoeEdit extends ShoeCreate {
  retired_on: string | null;
}

export interface ShoeMileage {
  id: number;
  brand: string;
  model: string;
  nickname: string | null;
  retired_on: string | null;
  runs: number;
  total_km: number;
  last_used: string | null; // ISO-8601 UTC
}

export type PbSource = "manual" | "auto";

export interface CurrentPb {
  id: number;
  distance_m: number;
  label: string;
  time_s: number;
  achieved_on: string; // ISO-8601 date
  run_id: number | null;
  notes: string | null;
  source: PbSource;
}

/** A PB recorded by hand (chip time, a race not ingested, ...). */
export interface PbCreate {
  distance_m: number;
  label: string;
  time_s: number;
  achieved_on: string; // ISO-8601 date
  notes: string | null;
}

/** Every field of an existing PB row is correctable. */
export type PbEdit = PbCreate;

export interface PbHistoryRow extends CurrentPb {}

/** A single bar in a bar chart (km per period). */
export interface Bar {
  label: string; // x axis tick
  value: number; // km
  title?: string; // hover text
  highlight?: boolean; // currently active day/month/year
}

/** Display-ready run row, formatted server-side in DISPLAY_TZ. */
export interface RunView {
  id: number;
  date: string; // YYYY-MM-DD local
  time: string; // HH:MM local
  title: string;
  distance_km: string;
  duration: string;
  pace: string;
  is_race: boolean;
  tags: string[];
  source: string;
  shoe: string;
}

/** One row of the interval session table (warmup / rep / rest / cooldown). */
export interface IntervalRowView {
  kind: "warmup" | "work" | "rest" | "cooldown";
  label: string; // 'warmup', 'rep 1', 'rest', 'cooldown'
  time: string; // '1:28'
  dist: string; // '427 m' / '1.24 km'
  pace: string; // `3'26"/km` or '-'
}

/** One row of the per-km splits table, formatted server-side. */
export interface SplitRowView {
  /** Cumulative distance at the end of the split, e.g. '1' or '7.42'. */
  km: string;
  time: string; // moving time spent in this split
  total: string; // moving time elapsed at the end of this split
  pace: string;
  /** Bar length 0..1; the fastest split is full, slower splits shrink. */
  paceRatio: number;
  gain: string; // '12 m' ascent in the split / '-' without elevation
  loss: string; // '8 m' descent in the split / '-' without elevation
  fastest: boolean;
  slowest: boolean;
}

/** Splits plus the table footer, formatted server-side. */
export interface SplitTable {
  rows: SplitRowView[];
  totalDistance: string; // '12.34'
  totalTime: string;
  avgPace: string;
  gain: string | null;
  loss: string | null;
}

/** Display-ready interval session breakdown, formatted server-side. */
export interface IntervalView {
  rows: IntervalRowView[];
  count: number; // reps
  work: string; // total work time, '8:45'
  rest: string; // total rest time, '10:14'
  pace: string; // avg pace across reps
}
