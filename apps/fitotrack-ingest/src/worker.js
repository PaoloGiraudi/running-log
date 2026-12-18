// Cloudflare Worker: FitoTrack -> Cloudflare D1 (runs) ingest endpoint.
//
// Receives FitoTrack's Auto Export HTTP POST (raw GPX body, no multipart) and
// stores a row in `runs` with source='fitotrack'. Idempotent via the existing
// unique partial index on (source, external_id).
//
// Auth model: a 256-bit secret token carried in the URL path, e.g.
//   POST https://<worker>.workers.dev/fitotrack/<token>
// FitoTrack can't set custom headers, so the URL itself is the credential.
// Protected by TLS in transit; 256 bits is un-guessable.

import { parseGpx } from "./gpx.js";

const SOURCE = "fitotrack";
const MAX_BODY = 4 * 1024 * 1024;
// FitoTrack workout-type ids that are runs. `track_intervals` is kept for
// existing phone setups; it is stored as a plain run. Anything the dashboard
// wants to say about a run (who you ran with, which session it was) is a tag
// set on the dashboard, not a workout type on the phone.
const RUNNING_WORKOUT_TYPES = new Set(["running", "track_intervals"]);

const INSERT_SQL = `INSERT INTO runs
  (started_at, duration_s, distance_m, title, source, external_id,
   is_race, shoe_id, shoe_source, notes, gpx, created_at, updated_at)
VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, ?, ?, ?)
ON CONFLICT (source, external_id) WHERE external_id IS NOT NULL DO NOTHING`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Constant-time string comparison; length-flawed only on size mismatch. */
function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

/**
 * Auto-generate a varied title from the run's start time and distance.
 * `rng` is injectable so tests can pick templates deterministically.
 */
export function generateTitle(startedAt, distanceM, tz, rng = Math.random) {
  const date = new Date(startedAt);

  const dayOfWeek = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    timeZone: tz,
  }).format(date);

  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: tz,
    }).format(date),
  );
  let timeOfDay;
  if (hour >= 5 && hour < 12) timeOfDay = "morning";
  else if (hour >= 12 && hour < 17) timeOfDay = "afternoon";
  else if (hour >= 17 && hour < 21) timeOfDay = "evening";
  else timeOfDay = "night";

  const length =
    distanceM < 5000 ? "short" : distanceM < 10000 ? "easy" : distanceM < 15000 ? "medium" : "long";

  // One decimal at most, and never a trailing ".0": 8043 m is "8k", not "8.0k".
  const kmStr = String(Math.round((distanceM / 1000) * 10) / 10);

  // Weighted templates: distance-including titles are more likely. No two
  // templates may produce the same title for the same run, or the weights lie.
  const templates = [
    { w: 4, fn: () => `${dayOfWeek} ${kmStr}k` },
    { w: 3, fn: () => `${timeOfDay} ${kmStr}k` },
    { w: 2, fn: () => `${dayOfWeek} ${timeOfDay} ${kmStr}k` },
    { w: 1, fn: () => `${dayOfWeek} run` },
    { w: 1, fn: () => `${timeOfDay} run` },
    { w: 1, fn: () => `${length} ${dayOfWeek} run` },
    { w: 1, fn: () => `${dayOfWeek} ${timeOfDay} run` },
    { w: 1, fn: () => `${length} ${timeOfDay} run` },
    { w: 1, fn: () => `${dayOfWeek} ${length} run` },
  ];

  const total = templates.reduce((s, t) => s + t.w, 0);
  let r = rng() * total;
  let title = templates[templates.length - 1].fn();
  for (const t of templates) {
    r -= t.w;
    if (r <= 0) {
      title = t.fn();
      break;
    }
  }
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/**
 * The default shoe is a checkbox on the dashboard's Shoes page, stored on the
 * shoes row (`is_default = 1`). A deployment without a default stores no shoe;
 * shoes can always be set per run in the dashboard afterwards.
 */
export async function defaultShoeId(db) {
  if (!db) throw new Error("D1 binding 'DB' is not configured");
  const row = await db.prepare("SELECT id FROM shoes WHERE is_default = 1 LIMIT 1").first();
  const id = Number(row?.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Insert one run. D1 reports `meta.changes`: 1 for a new row, 0 for a retried
 * duplicate absorbed by the partial unique index.
 */
async function insertRun(env, args) {
  if (!env.DB) throw new Error("D1 binding 'DB' is not configured");
  const result = await env.DB.prepare(INSERT_SQL)
    .bind(...args)
    .run();
  return result.meta?.changes ?? 0;
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// Custom ids following the documented "intervals" convention (`intervals`,
// `intervals3`, ...). The dashboard detects interval sessions from the GPX
// itself, so the type is only an accept/drop filter.
export function isRunningWorkout(workoutType) {
  if (typeof workoutType !== "string") return false;
  return RUNNING_WORKOUT_TYPES.has(workoutType) || workoutType.startsWith("intervals");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const seg = url.pathname.split("/").filter(Boolean); // ["fitotrack", "<token>"]

    if (request.method !== "POST") return json(405, { error: "method not allowed" });
    if (seg[0] !== "fitotrack" || seg.length !== 2) {
      return json(404, { error: "not found" });
    }

    // 1) Auth gate - before any work.
    if (!env.ENDPOINT_TOKEN || !timingSafeEqual(seg[1], env.ENDPOINT_TOKEN)) {
      // A stale token in FitoTrack looks exactly like a missing one from the
      // outside: HTTP 401, no row, and the app swallows the error. Log enough
      // to tell a rotated token (same length, different value) apart from a
      // wrong address without writing the secret itself.
      console.warn(
        JSON.stringify({
          at: "ingest",
          outcome: "unauthorized",
          tokenLen: seg[1]?.length ?? 0,
          userAgent: request.headers.get("User-Agent"),
          fType: request.headers.get("FitoTrack-Type"),
          wType: request.headers.get("FitoTrack-Workout-Type"),
        }),
      );
      return json(401, { error: "unauthorized" });
    }

    // 2) Filter by FitoTrack's predefined headers.
    const fType = request.headers.get("FitoTrack-Type");
    const wType = request.headers.get("FitoTrack-Workout-Type");
    const tsHdr = request.headers.get("FitoTrack-Timestamp");
    if (fType !== "workout-gpx") {
      console.log(
        JSON.stringify({ at: "ingest", outcome: "ignored", reason: "source", fType, wType }),
      );
      return json(200, { ok: true, ignored: true, reason: `type=${fType}` });
    }
    if (!isRunningWorkout(wType)) {
      console.log(
        JSON.stringify({ at: "ingest", outcome: "ignored", reason: "workout-type", fType, wType }),
      );
      return json(200, { ok: true, ignored: true, reason: `workout-type=${wType}` });
    }

    // 3) Body size guard.
    const contentLen = Number(request.headers.get("Content-Length") || 0);
    if (contentLen > MAX_BODY) return json(413, { error: "too large" });

    // 4) Read + parse GPX.
    const rawGpx = await request.text();
    if (rawGpx.length > MAX_BODY) return json(413, { error: "too large" });

    let parsed;
    try {
      // movingTime: store FitoTrack's pause-excluded "running" duration so the
      // dashboard's pace matches the app. Falls back to raw trackpoint span
      // only when the GPX can't be turned into a moving time.
      parsed = parseGpx(rawGpx, { movingTime: true });
    } catch (e) {
      return json(400, { ok: false, error: "invalid_gpx", detail: e.message });
    }
    if (!(parsed.points > 0) || !Number.isFinite(parsed.distance_m)) {
      // A truncated or trackpoint-less body parses into null metrics; reject it
      // as a client error instead of letting D1 fail the NOT NULL columns.
      return json(400, { ok: false, error: "invalid_gpx", detail: "no trackpoints" });
    }

    // 5) Build external_id. Prefer FitoTrack-Timestamp (epoch millis) so
    //    WorkManager retries are idempotent; fall back to started_at.
    const external_id =
      tsHdr && /^\d+$/.test(tsHdr) ? `${SOURCE}-${tsHdr}` : `${SOURCE}-${parsed.started_at}`;

    // 6) Auto-generate title from start time and distance.
    const tz = env.DISPLAY_TZ || "UTC";
    const title = generateTitle(parsed.started_at, parsed.distance_m, tz);

    // 7) Insert with the dashboard's default shoe, if one is marked. The run
    //    stays editable later; ingest records its own assignment as 'ingest'.
    const now = new Date().toISOString();
    let shoeId = null;
    let affected;
    try {
      shoeId = await defaultShoeId(env.DB);
      affected = await insertRun(env, [
        parsed.started_at, // started_at
        parsed.duration_s, // duration_s
        parsed.distance_m, // distance_m
        title, // title
        SOURCE, // source
        external_id, // external_id
        shoeId, // shoe_id
        shoeId != null ? "ingest" : "none", // shoe_source
        rawGpx, // gpx
        now, // created_at
        now, // updated_at
      ]);
    } catch (e) {
      // 500 -> HttpURLConnection throws -> WorkManager retries later.
      console.error(JSON.stringify({ at: "ingest", outcome: "db_error", detail: e.message }));
      return json(500, { ok: false, error: "db_error", detail: e.message });
    }

    console.log(
      JSON.stringify({
        at: "ingest",
        outcome: affected === 1 ? "inserted" : "duplicate",
        external_id,
        started_at: parsed.started_at,
        distance_m: parsed.distance_m,
        duration_s: parsed.duration_s,
        points: parsed.points,
        fType,
        wType,
      }),
    );

    return json(200, {
      ok: true,
      inserted: affected === 1,
      duplicate: affected === 0,
      external_id,
      started_at: parsed.started_at,
      distance_m: parsed.distance_m,
      duration_s: parsed.duration_s,
      points: parsed.points,
      shoe_id: shoeId,
      title,
    });
  },
};
