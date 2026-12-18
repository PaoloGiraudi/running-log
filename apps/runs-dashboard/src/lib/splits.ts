import { fmtDuration, fmtKm, fmtPace, parseTimeInput } from "./format";
import type { Split } from "./runmath";
import type { SplitRowView, SplitTable, StoredSplit } from "./types";

// Turns the raw split numbers into the table the run detail page renders:
// per-split time, cumulative time, pace with a comparison bar, elevation and
// the footer totals. Kept pure so the formatting is unit-tested.

/**
 * Parse the manual-run splits textarea: one marker per line, `<km> <time>`
 * with CUMULATIVE elapsed time at that marker (chip times, treadmill splits -
 * the user's own data, never derived):
 *
 *     1 5:45
 *     2 11:30
 *     5 29:00
 *
 * Returns null on any malformed line, non-increasing km, non-increasing
 * time, or a marker past `maxKm` (the run's distance). Empty input -> [].
 */
export function parseSplitsInput(raw: string, maxKm: number): StoredSplit[] | null {
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const splits: StoredSplit[] = [];
  for (const line of lines) {
    const m = /^(\d+(?:\.\d{1,2})?)\s+(\S+)$/.exec(line);
    if (!m) return null;
    const km = Number(m[1]);
    const timeS = parseTimeInput(m[2]);
    if (timeS == null || timeS <= 0) return null;
    if (km <= 0 || km > Math.max(maxKm, 0) + 0.001) return null;
    const prev = splits[splits.length - 1];
    if (prev && (km <= prev.km || timeS <= prev.time_s)) return null;
    splits.push({ km, time_s: timeS });
  }
  return splits;
}

interface RawSplit {
  endM: number; // cumulative distance at the end of the split
  distM: number; // distance covered by the split
  timeS: number; // moving seconds in the split
  cumS: number; // moving seconds at the end of the split
  gainM: number;
  lossM: number;
}

function kmMarker(km: number): string {
  // Full kilometers read as integers; a partial last split keeps 2 decimals.
  return Math.abs(km - Math.round(km)) < 0.005 ? String(Math.round(km)) : km.toFixed(2);
}

function buildTable(raw: RawSplit[], hasElevation: boolean): SplitTable {
  const paces = raw.map((r) => (r.distM > 0 ? (r.timeS * 1000) / r.distM : 0));
  const valid = paces.filter((p) => p > 0);
  const fastest = valid.length > 0 ? Math.min(...valid) : 0;
  const slowest = valid.length > 0 ? Math.max(...valid) : 0;
  // Sub-second spread is noise from interpolation, not a fast/slow split.
  const highlight = valid.length >= 3 && slowest - fastest >= 2;

  const rows: SplitRowView[] = raw.map((r, i) => {
    const pace = paces[i];
    return {
      km: kmMarker(r.endM / 1000),
      time: fmtDuration(r.timeS),
      total: fmtDuration(r.cumS),
      pace: fmtPace(pace),
      // Bar length relative to the fastest split: quick splits look long.
      paceRatio: fastest > 0 && pace > 0 ? Math.max(0.08, Math.min(1, fastest / pace)) : 0,
      gain: hasElevation ? `${Math.round(r.gainM)} m` : "-",
      loss: hasElevation ? `${Math.round(r.lossM)} m` : "-",
      fastest: highlight && pace > 0 && pace === fastest,
      slowest: highlight && pace > 0 && pace === slowest,
    };
  });

  const last = raw[raw.length - 1];
  const totalS = last?.cumS ?? 0;
  const totalM = last?.endM ?? 0;
  const gain = raw.reduce((sum, r) => sum + r.gainM, 0);
  const loss = raw.reduce((sum, r) => sum + r.lossM, 0);

  return {
    rows,
    totalDistance: fmtKm(totalM),
    totalTime: fmtDuration(totalS),
    avgPace: fmtPace(totalM > 0 ? (totalS * 1000) / totalM : null),
    gain: hasElevation ? `${Math.round(gain)} m` : null,
    loss: hasElevation ? `${Math.round(loss)} m` : null,
  };
}

/** Splits derived from GPX trackpoints (moving time + elevation). */
export function splitTableFromGpx(splits: Split[], hasElevation: boolean): SplitTable {
  let endM = 0;
  const raw = splits.map((s) => {
    endM += s.dist_m;
    return {
      endM,
      distM: s.dist_m,
      timeS: s.time_s,
      cumS: s.cum_s,
      gainM: s.ele_gain_m,
      lossM: s.ele_loss_m,
    };
  });
  return buildTable(raw, hasElevation);
}

/**
 * Splits stored on the run (manual entries: cumulative chip/watch times, no
 * elevation). Each marker's segment is the difference from the previous one.
 */
export function splitTableFromStored(splits: StoredSplit[]): SplitTable {
  const raw: RawSplit[] = [];
  let prevKm = 0;
  let prevS = 0;
  for (const s of splits) {
    raw.push({
      endM: s.km * 1000,
      distM: Math.max(0, (s.km - prevKm) * 1000),
      timeS: Math.max(0, s.time_s - prevS),
      cumS: s.time_s,
      gainM: 0,
      lossM: 0,
    });
    prevKm = s.km;
    prevS = s.time_s;
  }
  return buildTable(raw, false);
}
