// Fastest standard-distance efforts inside a run. GPS tracks use the same
// cumulative moving-time route as splits, so pauses do not distort a best
// effort; manual runs use their entered splits, or the exact time when the
// run itself matches a standard distance.

import type { GpxPoint } from "./gpx";
import { STANDARD_PB_DISTANCES } from "./pbs";
import { routeSamples } from "./runmath";
import type { StoredSplit } from "./types";

export interface BestEffort {
  distance_m: number;
  time_s: number;
}

const EPS = 1e-6;

/**
 * Conservative floor (seconds) for a plausible all-out effort at each tracked
 * distance. Generous margins over world records still reject GPS glitches and
 * interval/rest compression that produce impossible times.
 */
export const MIN_EFFORT_TIME_S: Record<number, number> = {
  1500: 200, // 3:20 (WR 3:26)
  1609: 220, // 3:40 (WR 3:43)
  3000: 430, // 7:10 (WR 7:20)
  5000: 750, // 12:30 (WR 12:49)
  10000: 1560, // 26:00 (WR 26:11)
  21097: 3420, // 57:00 (WR 57:31)
  42195: 7200, // 2:00:00 (WR 2:00:35)
};

/** True when every detected effort is physically plausible. */
export function effortsArePlausible(efforts: BestEffort[]): boolean {
  return efforts.every((e) => e.time_s >= (MIN_EFFORT_TIME_S[e.distance_m] ?? 0));
}

function standardDistances(): number[] {
  return STANDARD_PB_DISTANCES.map((d) => d.distance_m);
}

/**
 * Fastest window of exactly `distanceM` on a cumulative (distance, time)
 * path. The path is piecewise linear between samples; an optimum starts or
 * ends on a sample, so checking both alignments covers the exact minimum.
 */
function fastestWindow(points: { d: number; t: number }[], distanceM: number): number | null {
  if (points.length < 2) return null;
  const totalD = points[points.length - 1].d;
  if (totalD + EPS < distanceM) return null;

  let best = Infinity;

  // Windows that start at a sample.
  let j = 1;
  for (let i = 0; i < points.length; i++) {
    const start = points[i];
    const target = start.d + distanceM;
    if (target > totalD + EPS) break;
    if (j <= i) j = i + 1;
    while (j < points.length && points[j].d < target) j++;
    let endT: number;
    if (j >= points.length) {
      endT = points[points.length - 1].t;
    } else {
      const a = points[j - 1];
      const b = points[j];
      const span = b.d - a.d;
      const f = span > 0 ? (target - a.d) / span : 0;
      endT = a.t + f * (b.t - a.t);
    }
    const dt = endT - start.t;
    if (dt < best) best = dt;
  }

  // Windows that end at a sample.
  let i = 0;
  for (let endIndex = 1; endIndex < points.length; endIndex++) {
    const end = points[endIndex];
    const target = end.d - distanceM;
    if (target < -EPS) continue;
    let startT: number;
    if (target <= EPS) {
      startT = points[0].t;
    } else {
      while (i + 1 < points.length && points[i + 1].d < target) i++;
      const a = points[i];
      const b = points[i + 1];
      const span = b.d - a.d;
      const f = span > 0 ? (target - a.d) / span : 0;
      startT = a.t + f * (b.t - a.t);
    }
    const dt = end.t - startT;
    if (dt < best) best = dt;
  }

  return Number.isFinite(best) && best > 0 ? best : null;
}

export function fastestEffortsFromPath(
  points: { d: number; t: number }[],
  distances: number[] = standardDistances(),
): BestEffort[] {
  const out: BestEffort[] = [];
  for (const distance_m of distances) {
    const seconds = fastestWindow(points, distance_m);
    if (seconds == null) continue;
    out.push({ distance_m, time_s: Math.max(1, Math.round(seconds)) });
  }
  return out;
}

/** Fastest standard-distance efforts in a timed GPS track (moving time). */
export function fastestEffortsFromTrack(
  pts: GpxPoint[],
  distances: number[] = standardDistances(),
): BestEffort[] {
  return fastestEffortsFromPath(routeSamples(pts), distances);
}

/** Fastest efforts from a run's stored numbers: entered splits, or an exact standard distance. */
export function fastestEffortsFromStoredRun(
  distanceM: number,
  durationS: number,
  splits: StoredSplit[] | null | undefined,
  distances: number[] = standardDistances(),
): BestEffort[] {
  if (distanceM <= 0 || durationS <= 0) return [];

  if (splits && splits.length > 0) {
    const points: { d: number; t: number }[] = [{ d: 0, t: 0 }];
    for (const split of splits) {
      const d = split.km * 1000;
      const prev = points[points.length - 1];
      if (!Number.isFinite(d) || !Number.isFinite(split.time_s)) continue;
      if (d <= prev.d || split.time_s <= prev.t || d > distanceM + 0.5) continue;
      points.push({ d, t: split.time_s });
    }
    if (points.length > 1) {
      const last = points[points.length - 1];
      if (distanceM > last.d + 0.5 && durationS > last.t) {
        points.push({ d: distanceM, t: durationS });
      }
      return fastestEffortsFromPath(points, distances);
    }
  }

  if (!distances.includes(distanceM)) return [];
  return [{ distance_m: distanceM, time_s: Math.round(durationS) }];
}
