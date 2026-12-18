// GPX 1.1 parser for FitoTrack and other GPX exports.
//
// Iterates every <trkpt lat= lon=> element in document order, sums Vincenty
// geodesic metres (WGS84 ellipsoid, matching FitoTrack's mapsforge distance)
// between consecutive points, and derives duration from the first/last
// <time>. Returns the row fields the runs table needs. Works on
// namespace-prefixed or default-NS GPX because it matches element LOCAL names
// with a regex.
//
// Pauses: FitoTrack's app reports the pause-excluded "moving" duration. When
// that value is embedded (activeDuration=<ms> in the metadata <name> Workout
// string) it wins. Modern exports (v16.3+) no longer embed it, so when the
// caller opts in with { movingTime: true } the duration is derived from the
// trackpoints the same way the runs-dashboard does (see runmath.ts): recording
// gaps - FitoTrack logs no trackpoints while stationary - and stationary
// points are excluded. The moving-time helpers are a faithful port of
// apps/runs-dashboard/src/lib/runmath.ts so both consumers agree.

const NS_PREFIX = "(?:[a-zA-Z0-9_-]+:)?";

const TRKPT_RE = new RegExp(
  `<${NS_PREFIX}trkpt\\s+([^>]*?)>([\\s\\S]*?)<\\/${NS_PREFIX}trkpt>`,
  "g",
);
const TIME_RE = new RegExp(`<${NS_PREFIX}time>([^<]+)<\\/${NS_PREFIX}time>`);
// FitoTrack writes its GPS speed (m/s) into <extensions><speed> per trackpoint.
const SPEED_RE = new RegExp(`<${NS_PREFIX}speed>([^<]+)<\\/${NS_PREFIX}speed>`);
// FitoTrack embeds the workout summary in <metadata><name>: a Workout(...)
// string with activeDuration=<ms>, the timer's running time (pause-excluded).
const ACTIVE_DURATION_RE = /activeDuration=(\d+)/;

// --- moving-time thresholds (mirror runmath.ts INTERVAL_THRESHOLDS) ----------
/** Below this speed (m/s, ~2.5 km/h) a trackpoint counts as standing still. */
const MOVING_SPEED_MS = 0.7;
/** Minimum rest-gap length; also scaled with the file's sample cadence. */
const GAP_S = 10;
/** A recording gap must exceed gapMedianFactor x the median sample interval. */
const GAP_MEDIAN_FACTOR = 4;

function readAttr(attrs, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]+)"`).exec(attrs);
  return m ? m[1] : null;
}

// WGS84 ellipsoid, the model GPS coordinates are expressed in. This is the
// same Vincenty inverse formulation mapsforge uses for LatLong.vincentyDistance
// (FitoTrack's distance), so imported run totals agree with the phone app.
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_B = WGS84_A * (1 - WGS84_F);

function vincentyM(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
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
  let lambdaP;
  let iter = 0;
  let sinSigma;
  let cosSigma;
  let sigma;
  let sinAlpha;
  let cosSqAlpha;
  let cos2SigmaM;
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

/**
 * Effective rest-gap threshold for a trackpoint series: the longest of
 * `GAP_S` and `GAP_MEDIAN_FACTOR` x the median inter-point interval. FitoTrack
 * logs every ~2s while moving (median ~2-3s -> ~10-12s threshold); legacy
 * coarse-cadence GPX logs every ~10s (-> ~40s threshold, so normal cadence
 * is never mistaken for a recording gap).
 */
function adaptiveGapS(pts) {
  const dts = [];
  for (let i = 1; i < pts.length; i++) {
    const dt = (pts[i].tMs - pts[i - 1].tMs) / 1000;
    if (dt > 0) dts.push(dt);
  }
  if (dts.length === 0) return GAP_S;
  dts.sort((a, b) => a - b);
  const median = dts[Math.floor(dts.length / 2)];
  return Math.max(GAP_S, Math.ceil(median * GAP_MEDIAN_FACTOR));
}

/**
 * Classify the segment between trackpoints i-1 and i, splitting recording
 * gaps: FitoTrack logs nothing while stationary, so a long dt with little
 * distance is a rest. The trailing slice (one sample step, estimated from the
 * following segment's cadence) is the movement that produced the segment's
 * distance; the rest is standstill. A long dt whose average speed is still
 * >= MOVING_SPEED_MS is a logging hole while moving and stays one segment.
 * Returns parts with t0/t1 in seconds from run start and speed in m/s.
 */
function segmentParts(pts, i, gapS) {
  const t0 = pts[0].tMs;
  const ta = (pts[i - 1].tMs - t0) / 1000;
  const tb = (pts[i].tMs - t0) / 1000;
  const dt = tb - ta;
  if (dt <= 0) return [];
  const d = vincentyM(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);

  if (dt <= gapS) {
    // Normal segment: prefer the device's own <speed> when present.
    return [{ t0: ta, t1: tb, speed: pts[i].speedMs ?? d / dt }];
  }
  if (d / dt >= MOVING_SPEED_MS) {
    // Logging hole while moving: one continuous segment, span-average speed.
    return [{ t0: ta, t1: tb, speed: d / dt }];
  }

  // Recording gap: standstill plus the trailing movement step. The step's
  // speed is the device's reading at the post-gap point when present.
  const nextDt = i + 1 < pts.length ? (pts[i + 1].tMs - pts[i].tMs) / 1000 : 0;
  const stepS = Math.min(nextDt, gapS);
  if (stepS > 0 && dt - stepS > 0) {
    return [
      { t0: ta, t1: tb - stepS, speed: 0 },
      { t0: tb - stepS, t1: tb, speed: pts[i].speedMs ?? d / stepS },
    ];
  }
  return [{ t0: ta, t1: tb, speed: 0 }];
}

/**
 * Time spent actually running: sums inter-point deltas for moving segments,
 * excluding recording gaps (rests, where nothing was logged) and stationary
 * points. Approximates FitoTrack's activeDuration for exports that no longer
 * embed it.
 */
function computeMovingTimeS(pts) {
  const gapS = adaptiveGapS(pts);
  let moving = 0;
  for (let i = 1; i < pts.length; i++) {
    for (const p of segmentParts(pts, i, gapS)) {
      if (p.speed >= MOVING_SPEED_MS) moving += p.t1 - p.t0;
    }
  }
  return Math.round(moving);
}

/**
 * Parse a GPX 1.1 document string.
 * @param {string} xml
 * @param {{ movingTime?: boolean }} [opts] - when true and no activeDuration
 *   metadata is present, derive the pause-excluded moving duration from the
 *   trackpoints (FitoTrack parity) instead of the raw first-to-last span.
 * @returns {{started_at: string, duration_s: number, distance_m: number, points: number}}
 * @throws {Error} when fewer than 2 usable trackpoints are found.
 */
export function parseGpx(xml, { movingTime = false } = {}) {
  // Prefer FitoTrack's own active (moving) duration from the <name> Workout
  // metadata: it excludes pause time, which raw trackpoint timestamps include.
  const activeMs = Number((ACTIVE_DURATION_RE.exec(xml) || [])[1]);
  const activeDurationS =
    Number.isFinite(activeMs) && activeMs > 0 ? Math.round(activeMs / 1000) : null;

  const pts = [];
  let m;
  while ((m = TRKPT_RE.exec(xml)) !== null) {
    const attrs = m[1];
    const inner = m[2];
    const lat = readAttr(attrs, "lat");
    const lon = readAttr(attrs, "lon");
    if (lat == null || lon == null) continue;
    const tMatch = TIME_RE.exec(inner);
    if (!tMatch) continue;
    const tStr = tMatch[1].trim();
    const tMs = Date.parse(tStr);
    if (!Number.isFinite(tMs)) continue;
    const sMatch = SPEED_RE.exec(inner);
    const speed = sMatch ? Number(sMatch[1]) : null;
    pts.push({
      lat: +lat,
      lon: +lon,
      tMs,
      speedMs: speed != null && Number.isFinite(speed) && speed >= 0 ? speed : null,
    });
  }
  // self-closing trkpt (no inner time) can't carry a time -> not usable.

  if (pts.length < 2) {
    throw new Error(`too few usable trackpoints: ${pts.length}`);
  }

  let dist = 0;
  for (let i = 1; i < pts.length; i++) {
    dist += vincentyM(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
  }

  const duration_s =
    activeDurationS ??
    (movingTime
      ? computeMovingTimeS(pts)
      : Math.round((pts[pts.length - 1].tMs - pts[0].tMs) / 1000));
  const distance_m = Math.round(dist);
  const started_at = new Date(pts[0].tMs).toISOString();

  return { started_at, duration_s, distance_m, points: pts.length };
}
