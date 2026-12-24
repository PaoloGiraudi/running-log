// Derived run metrics from GPX trackpoints: splits, moving time, interval
// detection, route simplification. Pure functions, used server-side by the
// run detail page.

import type { GpxPoint } from "./gpx";

// WGS84 ellipsoid, the model GPS coordinates are expressed in. This is the
// same Vincenty inverse formulation mapsforge uses for LatLong.vincentyDistance
// (FitoTrack's distance), so dashboard splits and totals agree with the phone app.
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_B = WGS84_A * (1 - WGS84_F);

export function vincentyM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const L = toRad(lon2 - lon1);

  const U1 = Math.atan((1 - WGS84_F) * Math.tan(phi1));
  const U2 = Math.atan((1 - WGS84_F) * Math.tan(phi2));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);

  let lambda = L;
  let lambdaP = 0;
  let iter = 0;
  let sinSigma = 0;
  let cosSigma = 0;
  let sigma = 0;
  let sinAlpha = 0;
  let cosSqAlpha = 0;
  let cos2SigmaM = 0;
  do {
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    sinSigma = Math.sqrt(
      (cosU2 * sinLambda) ** 2 + (cosU1 * sinU2 - sinU1 * cosU2 * cosLambda) ** 2,
    );
    if (sinSigma === 0) return 0;
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
    const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
    lambdaP = lambda;
    lambda =
      L +
      (1 - C) *
        WGS84_F *
        sinAlpha *
        (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
  } while (Math.abs(lambda - lambdaP) > 1e-12 && ++iter < 200);

  const uSq = (cosSqAlpha * (WGS84_A ** 2 - WGS84_B ** 2)) / WGS84_B ** 2;
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma =
    B *
    sinSigma *
    (cos2SigmaM +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM ** 2) -
          (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)));
  return WGS84_B * A * (sigma - deltaSigma);
}

export interface Split {
  km: number; // 1-based split index
  dist_m: number; // distance covered by this split (the last one may be partial)
  time_s: number; // moving seconds spent in this split
  cum_s: number; // moving seconds elapsed at the end of this split
  pace_s_per_km: number;
  ele_gain_m: number; // positive ascent in this split
  ele_loss_m: number; // positive descent in this split
}

export interface ElevationStats {
  gain_m: number;
  loss_m: number;
}

// Altimeter noise: a direction change is only counted once it clears this many
// meters, otherwise a flat run accumulates ascent from sensor jitter.
const ELE_THRESHOLD_M = 1.5;
// Centered moving average radius, in trackpoints, applied before the threshold.
const ELE_SMOOTH_RADIUS = 2;

/** Elevation per point, lightly smoothed when enough points carry <ele>. */
function smoothedElevation(pts: GpxPoint[]): (number | null)[] {
  const present = pts.reduce((n, p) => n + (p.ele != null ? 1 : 0), 0);
  if (present < 4) return pts.map((p) => p.ele);
  const out: (number | null)[] = Array.from({ length: pts.length }, () => null);
  for (let i = 0; i < pts.length; i++) {
    let sum = 0;
    let n = 0;
    const from = Math.max(0, i - ELE_SMOOTH_RADIUS);
    const to = Math.min(pts.length - 1, i + ELE_SMOOTH_RADIUS);
    for (let j = from; j <= to; j++) {
      const ele = pts[j].ele;
      if (ele != null) {
        sum += ele;
        n++;
      }
    }
    out[i] = n > 0 ? sum / n : null;
  }
  return out;
}

/** Cumulative ascent/descent (monotonic) at every trackpoint. */
function cumulativeElevation(pts: GpxPoint[]): { gain: number[]; loss: number[] } {
  const ele = smoothedElevation(pts);
  const gain: number[] = Array.from({ length: pts.length }, () => 0);
  const loss: number[] = Array.from({ length: pts.length }, () => 0);
  let g = 0;
  let l = 0;
  let ref: number | null = null;
  for (let i = 0; i < pts.length; i++) {
    const e = ele[i];
    if (e != null) {
      if (ref == null) ref = e;
      else if (e > ref + ELE_THRESHOLD_M) {
        g += e - ref;
        ref = e;
      } else if (e < ref - ELE_THRESHOLD_M) {
        l += ref - e;
        ref = e;
      }
    }
    gain[i] = g;
    loss[i] = l;
  }
  return { gain, loss };
}

/** Elevation gained and lost over the whole track, or null without <ele>. */
export function runElevation(pts: GpxPoint[]): ElevationStats | null {
  const present = pts.reduce((n, p) => n + (p.ele != null ? 1 : 0), 0);
  if (present < 2) return null;
  const ele = cumulativeElevation(pts);
  const last = pts.length - 1;
  return { gain_m: ele.gain[last], loss_m: ele.loss[last] };
}

/** Moving seconds for the segment ending at trackpoint i (see computeMovingTime). */
function movingSeconds(pts: GpxPoint[], i: number, gapS: number): number {
  let seconds = 0;
  for (const part of segmentParts(pts, i, gapS, MOVING_SPEED_MS)) {
    if (part.speed >= MOVING_SPEED_MS) seconds += part.t1 - part.t0;
  }
  return seconds;
}

export interface RouteSample {
  d: number; // cumulative distance, m
  t: number; // cumulative moving time, s
  gain: number; // cumulative ascent, m
  loss: number; // cumulative descent, m
}

/** Cumulative distance / moving time / elevation at every trackpoint. */
export function routeSamples(pts: GpxPoint[]): RouteSample[] {
  const ele = cumulativeElevation(pts);
  const gap = adaptiveGapS(pts);
  const samples: RouteSample[] = [{ d: 0, t: 0, gain: 0, loss: 0 }];
  let d = 0;
  let t = 0;
  for (let i = 1; i < pts.length; i++) {
    d += vincentyM(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
    t += movingSeconds(pts, i, gap);
    samples.push({ d, t, gain: ele.gain[i], loss: ele.loss[i] });
  }
  return samples;
}

/**
 * Per-km splits. Distances and times are linearly interpolated at each 1000m
 * boundary; times are moving time (pauses and recording gaps excluded), so the
 * cumulative column matches the run's duration tile. Elevation is the positive
 * ascent / descent inside each split (0 when the GPX has no <ele>). The final
 * partial split is included when it covers >= 100m.
 */
export function computeSplits(pts: GpxPoint[]): Split[] {
  const samples = routeSamples(pts);
  const total = samples[samples.length - 1];
  const splits: Split[] = [];
  let prev: RouteSample = samples[0];
  let idx = 1;

  for (let boundary = 1000; boundary <= total.d; boundary += 1000) {
    while (idx < samples.length && samples[idx].d < boundary) idx++;
    if (idx >= samples.length) break;
    const a = samples[idx - 1];
    const b = samples[idx];
    const span = b.d - a.d;
    const f = span > 0 ? (boundary - a.d) / span : 0;
    const at: RouteSample = {
      d: boundary,
      t: a.t + f * (b.t - a.t),
      gain: a.gain + f * (b.gain - a.gain),
      loss: a.loss + f * (b.loss - a.loss),
    };
    const distM = at.d - prev.d;
    const timeS = at.t - prev.t;
    splits.push({
      km: splits.length + 1,
      dist_m: distM,
      time_s: timeS,
      cum_s: at.t,
      pace_s_per_km: distM > 0 ? (timeS / distM) * 1000 : 0,
      ele_gain_m: at.gain - prev.gain,
      ele_loss_m: at.loss - prev.loss,
    });
    prev = at;
  }

  const partialM = total.d - prev.d;
  const partialS = total.t - prev.t;
  if (partialM >= 100 && partialS > 0) {
    splits.push({
      km: splits.length + 1,
      dist_m: partialM,
      time_s: partialS,
      cum_s: total.t,
      pace_s_per_km: (partialS / partialM) * 1000,
      ele_gain_m: total.gain - prev.gain,
      ele_loss_m: total.loss - prev.loss,
    });
  }
  return splits;
}

/** Stride-sample a route down to at most `max` points (always keeps endpoints). */
export function simplifyRoute<T>(pts: T[], max = 250): T[] {
  if (pts.length <= max) return pts;
  const stride = (pts.length - 1) / (max - 1);
  const out: T[] = [];
  for (let i = 0; i < max - 1; i++) out.push(pts[Math.round(i * stride)]);
  out.push(pts[pts.length - 1]);
  return out;
}

// --- moving time + interval detection ----------------------------------------------
//
// Interval sessions appear in GPX as an alternating speed pattern: sustained
// "work" phases above a pace threshold separated by recovery phases. A
// recovery counts when it is a genuine recording gap - FitoTrack logs no
// trackpoints while stationary, so a real stop covers almost no ground - or
// when it is clearly slower movement: a walk/jog-down (hill sprints, general
// intervals) whose pace sits below a recovery ceiling and well under the
// neighbouring reps. A "recovery" that is merely a bit slower (a normal
// run's pace variation) rejects the whole session, so steady/easy runs never
// misfire.

/** Detection thresholds, tunable. Speeds in m/s, times in seconds. */
export const INTERVAL_THRESHOLDS = {
  /** At/above this speed a segment counts as work (~12.2 km/h). */
  workSpeedMs: 3.4,
  /** Minimum rest-gap length; the effective threshold also scales with the
   * file's sample cadence (see adaptiveGapS), so ~10s-cadence GPX (legacy,
   * mock) is not misread as one long recording gap. */
  gapS: 10,
  /** A recording gap must exceed gapMedianFactor x the median sample interval. */
  gapMedianFactor: 4,
  /** Work phases shorter than this are GPS jitter / noise. Lower than a
   * classic rep because time-based reps (hill sprints) only spend part of
   * their effort above workSpeedMs - the boundaries are widened afterwards. */
  minWorkS: 10,
  /** Work phases longer than this are tempo segments, not intervals. */
  maxWorkS: 600,
  /** Recoveries shorter than this between two works are a mid-interval dip. */
  minRecoveryS: 10,
  /** Minimum repeated work phases to call the run an interval session. */
  minIntervals: 3,
  /** Rep boundaries are widened to where speed crosses workSpeedMs x this. */
  boundaryFactor: 0.8,
  /** At/above this average speed a moving "recovery" is just running
   * (~6:25/km) and cannot count as rest - it would misread pace variation
   * on a steady run as intervals. */
  recoveryCeilingMs: 2.6,
  /** A moving recovery must also be slower than this x the neighbouring
   * reps' speed, so a marginal dip is never mistaken for a real rest. */
  contrastFactor: 0.72,
};

/**
 * Effective rest-gap threshold for a trackpoint series: the longest of
 * `minS` and `factor` x the median inter-point interval. FitoTrack logs
 * every ~2s while moving (median ~2-3s -> ~10-12s threshold); legacy and
 * mock GPX log every ~10s (-> ~40s threshold, so their normal cadence is
 * never mistaken for a recording gap).
 */
export function adaptiveGapS(
  pts: GpxPoint[],
  minS = INTERVAL_THRESHOLDS.gapS,
  factor = INTERVAL_THRESHOLDS.gapMedianFactor,
): number {
  const dts: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dt = (pts[i].tMs - pts[i - 1].tMs) / 1000;
    if (dt > 0) dts.push(dt);
  }
  if (dts.length === 0) return minS;
  dts.sort((a, b) => a - b);
  const median = dts[Math.floor(dts.length / 2)];
  return Math.max(minS, Math.ceil(median * factor));
}

/** Below this speed (m/s, ~2.5 km/h) a trackpoint counts as standing still. */
export const MOVING_SPEED_MS = 0.7;

/** One classified slice of an inter-point segment. */
export interface SegPart {
  t0: number; // s from run start
  t1: number;
  d: number; // m covered
  speed: number; // m/s over this slice; 0 for standstill
}

/**
 * Classify the segment between trackpoints i-1 and i, splitting recording
 * gaps: FitoTrack logs nothing while stationary, so a long dt with little
 * distance is a rest. The trailing slice (one sample step, estimated from
 * the following segment's cadence) is the movement that produced the
 * segment's distance; the rest is standstill. A long dt whose average speed
 * is still >= holeSpeedMs is a logging hole while moving and stays one
 * segment. Consumed by interval detection (holeSpeedMs = workSpeedMs) and
 * moving time (holeSpeedMs = MOVING_SPEED_MS).
 */
export function segmentParts(
  pts: GpxPoint[],
  i: number,
  gapS: number,
  holeSpeedMs: number,
): SegPart[] {
  const t0 = pts[0].tMs;
  const ta = (pts[i - 1].tMs - t0) / 1000;
  const tb = (pts[i].tMs - t0) / 1000;
  const dt = tb - ta;
  if (dt <= 0) return [];
  const d = vincentyM(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);

  if (dt <= gapS) {
    // Normal segment: prefer the device's own <speed> when present.
    return [{ t0: ta, t1: tb, d, speed: pts[i].speedMs ?? d / dt }];
  }
  if (d / dt >= holeSpeedMs) {
    // Logging hole while moving: one continuous segment, span-average speed.
    return [{ t0: ta, t1: tb, d, speed: d / dt }];
  }

  // Recording gap: standstill plus the trailing movement step. The step's
  // speed is the device's reading at the post-gap point when present.
  const nextDt = i + 1 < pts.length ? (pts[i + 1].tMs - pts[i].tMs) / 1000 : 0;
  const stepS = Math.min(nextDt, gapS);
  if (stepS > 0 && dt - stepS > 0) {
    return [
      { t0: ta, t1: tb - stepS, d: 0, speed: 0 },
      { t0: tb - stepS, t1: tb, d, speed: pts[i].speedMs ?? d / stepS },
    ];
  }
  return [{ t0: ta, t1: tb, d: 0, speed: 0 }];
}

/**
 * Time spent actually running: sums inter-point deltas for moving segments,
 * excluding recording gaps (rests, where nothing was logged) and stationary
 * points. Approximates FitoTrack's activeDuration for exports that no longer
 * embed it (v16.3+).
 */
export function computeMovingTime(pts: GpxPoint[], gapS?: number): number {
  const gap = gapS ?? adaptiveGapS(pts);
  let moving = 0;
  for (let i = 1; i < pts.length; i++) {
    for (const p of segmentParts(pts, i, gap, MOVING_SPEED_MS)) {
      if (p.speed >= MOVING_SPEED_MS) moving += p.t1 - p.t0;
    }
  }
  return moving;
}

export interface IntervalPhase {
  start_s: number; // seconds from run start
  end_s: number;
  dur_s: number;
  dist_m: number;
  pace_s_per_km: number | null; // null when no ground was covered
}

export interface IntervalAnalysis {
  warmup: IntervalPhase | null; // easy phase before the first interval (null: none)
  intervals: IntervalPhase[]; // the work phases
  recoveries: IntervalPhase[]; // rests between consecutive intervals (n-1 entries)
  cooldown: IntervalPhase | null; // easy phase after the last interval
  total_work_s: number;
  total_rest_s: number;
  avg_work_pace_s_per_km: number | null;
}

interface RawPhase {
  work: boolean;
  t0: number; // s from run start
  t1: number;
  d: number; // m covered
}

function mkPhase(work: boolean, t0: number, t1: number, d: number): RawPhase {
  return { work, t0, t1, d };
}

function toIntervalPhase(p: RawPhase): IntervalPhase {
  const dur = p.t1 - p.t0;
  return {
    start_s: p.t0,
    end_s: p.t1,
    dur_s: dur,
    dist_m: p.d,
    pace_s_per_km: p.d > 1 ? (dur / p.d) * 1000 : null,
  };
}

/** Fuse adjacent phases of the same class into one. */
function mergeSame(phases: RawPhase[]): RawPhase[] {
  const out: RawPhase[] = [];
  for (const p of phases) {
    const last = out[out.length - 1];
    if (last && last.work === p.work) {
      last.t1 = p.t1;
      last.d += p.d;
    } else {
      out.push({ ...p });
    }
  }
  return out;
}

/**
 * Detect an interval session in a GPX trackpoint series. Returns the phase
 * breakdown, or null when the run does not look like intervals (fewer than
 * `minIntervals` repeated work phases, or a recovery that is neither a stop
 * nor clearly slower movement).
 */
export function detectIntervals(pts: GpxPoint[]): IntervalAnalysis | null {
  const T = INTERVAL_THRESHOLDS;
  if (pts.length < 4) return null;
  const gapS = adaptiveGapS(pts);

  // 1) Classify each inter-point segment as work or recovery (gap segments
  //    are split into standstill + trailing movement step, see segmentParts).
  //    The raw slices are kept for the rep boundary refinement below.
  const raw: { t0: number; t1: number; d: number; sp: number }[] = [];
  let phases: RawPhase[] = [];
  for (let i = 1; i < pts.length; i++) {
    for (const p of segmentParts(pts, i, gapS, T.workSpeedMs)) {
      raw.push({ t0: p.t0, t1: p.t1, d: p.d, sp: p.speed });
      phases.push(mkPhase(p.speed >= T.workSpeedMs, p.t0, p.t1, p.d));
    }
  }
  if (phases.length < 3) return null;
  phases = mergeSame(phases);

  // 2) Smooth GPS jitter until stable:
  //    - a sub-minRecoveryS dip sandwiched between two works is part of the
  //      interval (mid-rep slowdown);
  //    - a sub-minWorkS work blip is noise and dissolves into the recovery
  //      around it.
  for (;;) {
    const iDip = phases.findIndex(
      (p, i) =>
        !p.work &&
        i > 0 &&
        i < phases.length - 1 &&
        p.t1 - p.t0 < T.minRecoveryS &&
        phases[i - 1].work &&
        phases[i + 1].work,
    );
    if (iDip >= 0) {
      phases = mergeSame(phases.map((p, i) => (i === iDip ? { ...p, work: true } : p)));
      continue;
    }
    const iBlip = phases.findIndex((p) => p.work && p.t1 - p.t0 < T.minWorkS);
    if (iBlip >= 0) {
      phases = mergeSame(phases.map((p, i) => (i === iBlip ? { ...p, work: false } : p)));
      continue;
    }
    break;
  }

  // 3) Collect the work phases that qualify as interval reps.
  const works = phases.filter(
    (p) => p.work && p.t1 - p.t0 >= T.minWorkS && p.t1 - p.t0 <= T.maxWorkS,
  );
  if (works.length < T.minIntervals) return null;

  // 4) Widen each rep to the neighbouring raw slices still at/above the
  //    boundary speed (workSpeedMs x boundaryFactor). This captures the
  //    acceleration/deceleration of time-based reps - a 40s hill sprint only
  //    spends ~20s above workSpeedMs - without swallowing a walk-down (~1.5
  //    m/s) or a standing rest (speed 0).
  const boundary = T.workSpeedMs * T.boundaryFactor;
  const widened: { t0: number; t1: number }[] = [];
  for (const w of works) {
    let a = w.t0;
    let b = w.t1;
    for (let i = raw.length - 1; i >= 0; i--) {
      const p = raw[i];
      if (p.t1 > w.t0) continue;
      if (p.sp >= boundary) a = p.t0;
      else break;
    }
    for (let i = 0; i < raw.length; i++) {
      const p = raw[i];
      if (p.t0 < w.t1) continue;
      if (p.sp >= boundary) b = p.t1;
      else break;
    }
    const prevEnd = widened.length ? widened[widened.length - 1].t1 : 0;
    if (a < prevEnd) a = widened[widened.length - 1].t1;
    widened.push({ t0: a, t1: b });
  }

  // Merge adjacent reps whose widened boundaries collided back into one.
  const reps: { t0: number; t1: number }[] = [];
  for (const r of widened) {
    const last = reps[reps.length - 1];
    if (last && r.t0 <= last.t1) last.t1 = Math.max(last.t1, r.t1);
    else reps.push({ ...r });
  }
  if (reps.length < T.minIntervals) return null;
  const first = reps[0];
  const last = reps[reps.length - 1];

  // 5) Recoveries between reps. A rest counts when it is a genuine recording
  //    gap (a stop covers almost no ground) or a slow moving recovery: at
  //    least minRecoveryS long, at or below the recovery ceiling, and clearly
  //    slower than the neighbouring reps. Otherwise the fast/slow pattern is
  //    just a normal run's pace variation and the session is rejected.
  const seg = (from: number, to: number) =>
    raw.reduce((s, p) => s + (p.t0 >= from && p.t1 <= to ? p.d : 0), 0);
  const repSpeed = (r: { t0: number; t1: number }) =>
    r.t1 - r.t0 > 0 ? seg(r.t0, r.t1) / (r.t1 - r.t0) : 0;

  const recoveries: IntervalPhase[] = [];
  for (let i = 1; i < reps.length; i++) {
    const from = reps[i - 1].t1;
    const to = reps[i].t0;
    const dur = to - from;
    if (dur <= 0) return null;
    const d = seg(from, to);
    const avg = d / dur;
    const workAvg = Math.min(repSpeed(reps[i - 1]), repSpeed(reps[i]));
    const gapLike = avg < MOVING_SPEED_MS;
    const slowLike =
      dur >= T.minRecoveryS &&
      avg <= T.recoveryCeilingMs &&
      workAvg > 0 &&
      avg <= T.contrastFactor * workAvg;
    if (!(gapLike || slowLike)) return null;
    recoveries.push(toIntervalPhase(mkPhase(false, from, to, d)));
  }

  const totalS = raw.length ? raw[raw.length - 1].t1 : 0;
  const warmup: IntervalPhase | null =
    first.t0 > 0 ? toIntervalPhase(mkPhase(false, 0, first.t0, seg(0, first.t0))) : null;
  const cooldown: IntervalPhase | null =
    last.t1 < totalS
      ? toIntervalPhase(mkPhase(false, last.t1, totalS, seg(last.t1, totalS)))
      : null;

  const totalWorkS = reps.reduce((s, r) => s + (r.t1 - r.t0), 0);
  const totalRestS = recoveries.reduce((s, r) => s + r.dur_s, 0);
  const workDistM = reps.reduce((s, r) => s + seg(r.t0, r.t1), 0);

  return {
    warmup,
    cooldown,
    intervals: reps.map((r) => toIntervalPhase(mkPhase(true, r.t0, r.t1, seg(r.t0, r.t1)))),
    recoveries,
    total_work_s: totalWorkS,
    total_rest_s: totalRestS,
    avg_work_pace_s_per_km: workDistM > 1 ? (totalWorkS / workDistM) * 1000 : null,
  };
}
