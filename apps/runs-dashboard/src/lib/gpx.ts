// GPX 1.1 trackpoint extraction, ported from apps/fitotrack-ingest/src/gpx.js.
// Same regex approach: matches element LOCAL names so namespace-prefixed and
// default-NS GPX both work. Runs server-side only (run detail page).

const NS_PREFIX = "(?:[a-zA-Z0-9_-]+:)?";

const TRKPT_RE = new RegExp(
  `<${NS_PREFIX}trkpt\\s+([^>]*?)>([\\s\\S]*?)<\\/${NS_PREFIX}trkpt>`,
  "g",
);
const TIME_RE = new RegExp(`<${NS_PREFIX}time>([^<]+)<\\/${NS_PREFIX}time>`);
const ELE_RE = new RegExp(`<${NS_PREFIX}ele>([^<]+)<\\/${NS_PREFIX}ele>`);
// FitoTrack writes its GPS speed (m/s) into <extensions><speed> per trackpoint.
const SPEED_RE = new RegExp(`<${NS_PREFIX}speed>([^<]+)<\\/${NS_PREFIX}speed>`);
// FitoTrack v16.0-16.2 embeds the workout summary in <metadata><name> as a
// Workout(...) string; activeDuration=<ms> is the pause-excluded timer time.
// (v16.3+ exports the comment there instead, so this is absent on new runs.)
const ACTIVE_DURATION_RE = /activeDuration=(\d+)/;

export interface GpxPoint {
  lat: number;
  lon: number;
  ele: number | null; // meters
  tMs: number; // epoch millis
  speedMs: number | null; // device-reported GPS speed, m/s (null when absent)
}

function readAttr(attrs: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]+)"`).exec(attrs);
  return m ? m[1] : null;
}

/**
 * Extract all usable trackpoints (lat/lon + time) in document order.
 * @throws {Error} when fewer than 2 usable trackpoints are found.
 */
export function parseGpxPoints(xml: string): GpxPoint[] {
  const pts: GpxPoint[] = [];
  let m: RegExpExecArray | null;
  TRKPT_RE.lastIndex = 0;
  while ((m = TRKPT_RE.exec(xml)) !== null) {
    const attrs = m[1];
    const inner = m[2];
    const lat = readAttr(attrs, "lat");
    const lon = readAttr(attrs, "lon");
    if (lat == null || lon == null) continue;
    const tMatch = TIME_RE.exec(inner);
    if (!tMatch) continue;
    const tMs = Date.parse(tMatch[1].trim());
    if (!Number.isFinite(tMs)) continue;
    const eMatch = ELE_RE.exec(inner);
    const ele = eMatch ? Number(eMatch[1]) : null;
    const sMatch = SPEED_RE.exec(inner);
    const speed = sMatch ? Number(sMatch[1]) : null;
    pts.push({
      lat: +lat,
      lon: +lon,
      ele: ele != null && Number.isFinite(ele) ? ele : null,
      tMs,
      speedMs: speed != null && Number.isFinite(speed) && speed >= 0 ? speed : null,
    });
  }
  if (pts.length < 2) {
    throw new Error(`too few usable trackpoints: ${pts.length}`);
  }
  return pts;
}

/**
 * Extract every trackpoint's lat/lon in document order, with no requirement
 * on a <time> element. Used for the route map when a GPX file carries no
 * timestamps (e.g. hand-made exports for manual runs) - the map needs only
 * coordinates; time-based features (splits, pace) come from stored data.
 */
export function parseGpxRoutePoints(xml: string): { lat: number; lon: number }[] {
  const pts: { lat: number; lon: number }[] = [];
  let m: RegExpExecArray | null;
  TRKPT_RE.lastIndex = 0;
  while ((m = TRKPT_RE.exec(xml)) !== null) {
    const lat = readAttr(m[1], "lat");
    const lon = readAttr(m[1], "lon");
    if (lat == null || lon == null) continue;
    pts.push({ lat: +lat, lon: +lon });
  }
  return pts;
}

/**
 * FitoTrack's pause-excluded active duration (ms) from the <name> Workout
 * metadata, or null when the document doesn't carry it (legacy GPX, FitoTrack
 * v16.3+).
 */
export function parseActiveDurationMs(xml: string): number | null {
  const m = ACTIVE_DURATION_RE.exec(xml);
  if (!m) return null;
  const ms = Number(m[1]);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}
