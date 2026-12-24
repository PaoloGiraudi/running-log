import { error, fail, redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { runById, runGpx, shoes } from "#lib/server/queries.js";
import { allTags } from "#lib/server/tags.js";
import { MAX_NOTES, MAX_TITLE, updateRun } from "#lib/server/run-mutations.js";
import { isIsoDate } from "#lib/server/forms.js";
import { isMockMode } from "#lib/server/mode.js";
import { MAX_TAGS_PER_RUN, normalizeTags, parseTagInput } from "#lib/tags.js";
import { parseGpxPoints, parseGpxRoutePoints, parseActiveDurationMs } from "#lib/gpx.js";
import type { GpxPoint } from "#lib/gpx.js";
import {
  computeSplits,
  simplifyRoute,
  computeMovingTime,
  detectIntervals,
  runElevation,
  type IntervalAnalysis,
} from "#lib/runmath.js";
import { splitTableFromGpx, splitTableFromStored } from "#lib/splits.js";
import type { IntervalRowView, IntervalView, SplitTable } from "#lib/types.js";
import { fmtDuration, fmtKm, fmtPace, fmtDist, parseKmInput, parseTimeInput } from "#lib/format.js";
import { localDate, localTime, localToUtcIso } from "#lib/tz.js";

function fmtPhase(p: { dur_s: number; dist_m: number; pace_s_per_km: number | null }): {
  time: string;
  dist: string;
  pace: string;
} {
  return { time: fmtDuration(p.dur_s), dist: fmtDist(p.dist_m), pace: fmtPace(p.pace_s_per_km) };
}

function buildIntervalRows(a: IntervalAnalysis): IntervalRowView[] {
  const rows: IntervalRowView[] = [];
  if (a.warmup) {
    rows.push({ kind: "warmup", label: "warmup", ...fmtPhase(a.warmup) });
  }
  for (const [i, w] of a.intervals.entries()) {
    rows.push({ kind: "work", label: `rep ${i + 1}`, ...fmtPhase(w) });
    // A rest's distance/pace is only meaningful when it moved (a walk/jog
    // recovery); a standing stop covers nothing, so it shows dashes.
    const r = a.recoveries[i];
    if (r) {
      rows.push({
        kind: "rest",
        label: "rest",
        time: fmtDuration(r.dur_s),
        dist: r.dist_m > 1 ? fmtDist(r.dist_m) : "-",
        pace: fmtPace(r.pace_s_per_km),
      });
    }
  }
  if (a.cooldown) {
    rows.push({ kind: "cooldown", label: "cooldown", ...fmtPhase(a.cooldown) });
  }
  return rows;
}

export const load: PageServerLoad = async ({ params, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) throw error(404, "not found");

  const tz = locals.settings.tz;
  // One D1 round trip's worth of latency is plenty: this is the page the
  // manual-run save lands on, so the four independent reads go together.
  const [run, gpx, shoeList, tagList] = await Promise.all([
    runById(locals.db, id),
    runGpx(locals.db, id),
    shoes(locals.db),
    allTags(locals.db),
  ]);
  if (!run) throw error(404, "not found");

  let route: { lat: number; lon: number }[] | null = null;
  let splitTable: SplitTable | null = null;
  let intervals: IntervalView | null = null;
  let movingS: number | null = null;
  let elevation: { gain: string; loss: string } | null = null;

  // Route map: the map needs only coordinates, so a GPX without timestamps
  // (hand-made exports for manual runs) still renders. Timed features below
  // are gated separately.
  if (gpx) {
    try {
      const routePts = parseGpxRoutePoints(gpx);
      if (routePts.length >= 2) route = simplifyRoute(routePts, 300);
    } catch {
      route = null;
    }
  }

  let timedPts: GpxPoint[] | null = null;
  if (gpx) {
    try {
      timedPts = parseGpxPoints(gpx);
    } catch {
      timedPts = null;
    }
  }

  // Elevation is useful on its own: a manual run can carry stored splits and
  // a bare route with elevation but no timestamps.
  if (timedPts) {
    const ele = runElevation(timedPts);
    if (ele) {
      elevation = { gain: `${Math.round(ele.gain_m)} m`, loss: `${Math.round(ele.loss_m)} m` };
    }
  }

  const storedSplits = run.splits;
  if (storedSplits && storedSplits.length > 0) {
    // Manually-entered splits (manual/race runs): cumulative times, no
    // elevation. Each row is the segment since the previous marker.
    splitTable = splitTableFromStored(storedSplits);
  } else if (timedPts) {
    // "Runned" time for the tile: prefer FitoTrack's own activeDuration
    // (pause-excluded, exact); fall back to computing the moving time from
    // the trackpoints (v16.3+ exports no longer embed activeDuration).
    const activeMs = parseActiveDurationMs(gpx as string);
    const trackMovingS =
      activeMs != null ? Math.round(activeMs / 1000) : Math.round(computeMovingTime(timedPts));

    // Rows imported before the pause fix stored the raw first-to-last span,
    // which is the only case where the stored number is not the moving time;
    // detect it (stored == span) and take the track's value. Every other row -
    // a modern ingest, or a correction from the edit sheet - already holds the
    // human's number, so the stored value wins.
    const spanS = Math.round((timedPts[timedPts.length - 1].tMs - timedPts[0].tMs) / 1000);
    movingS = Math.abs(run.duration_s - spanS) <= 2 ? trackMovingS : run.duration_s;

    const analysis = detectIntervals(timedPts);
    if (analysis) {
      intervals = {
        rows: buildIntervalRows(analysis),
        count: analysis.intervals.length,
        work: fmtDuration(analysis.total_work_s),
        rest: fmtDuration(analysis.total_rest_s),
        pace: fmtPace(analysis.avg_work_pace_s_per_km),
      };
    } else {
      splitTable = splitTableFromGpx(computeSplits(timedPts), elevation != null);
    }
  }

  return {
    run: {
      id: run.id,
      date: localDate(run.started_at, tz),
      time: localTime(run.started_at, tz),
      title: run.title?.trim() || "(untitled)",
      raw_title: run.title ?? "",
      // The editor's numbers: the distance is formatted to two decimals like
      // the tile, so a fitotrack run with metre precision does not prefill an
      // input value the form rejects. raw_distance_m lets an untouched field
      // keep the exact stored metres.
      raw_distance_km: fmtKm(run.distance_m),
      raw_distance_m: run.distance_m,
      raw_duration_s: movingS ?? run.duration_s,
      distance_km: fmtKm(run.distance_m),
      duration: fmtDuration(movingS ?? run.duration_s),
      // Keep pace on the same pause-excluded basis as the duration tile:
      // derive it from the moving time when the GPX parsed, else the stored
      // avg pace. (The stored duration_s is the moving time for runs ingested
      // after the pause fix; historical runs still carry the raw span.)
      pace: fmtPace(
        movingS != null && run.distance_m > 0
          ? (movingS * 1000) / run.distance_m
          : run.avg_pace_s_per_km,
      ),
      is_race: run.is_race === 1,
      tags: run.tags,
      source: run.source,
      shoe: run.shoe_label ?? "-",
      shoe_id: run.shoe_id,
      shoe_source: run.shoe_source,
      notes: run.notes,
      external_id: run.external_id,
    },
    // Options for the editor form at the bottom of the page. `shoes` keeps
    // retired pairs so an existing assignment still renders.
    edit: {
      shoes: shoeList.map((s) => ({
        id: s.id,
        label: `${s.brand} ${s.model}${s.nickname ? ` (${s.nickname})` : ""}`,
        retired: s.retired_on != null,
      })),
      tags: tagList.map((t) => t.name),
      maxTitle: MAX_TITLE,
      maxNotes: MAX_NOTES,
      maxTags: MAX_TAGS_PER_RUN,
      mock: isMockMode(),
    },
    route,
    splitTable,
    elevation,
    intervals,
    prev_id: run.prev_id,
    next_id: run.next_id,
  };
};

export const actions: Actions = {
  // Correct a run after the fact: FitoTrack records the track, but only you
  // know the shoe, the notes and what the session was for - and sometimes the
  // track itself is off (a treadmill run, a paused watch, a wrong shoe).
  edit: async ({ request, params, locals }) => {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) throw error(404, "not found");

    const form = await request.formData();
    const field = (name: string): string => {
      const value = form.get(name);
      return typeof value === "string" ? value : "";
    };

    // Local wall time -> UTC, in the owner's display timezone.
    const date = field("date");
    if (!isIsoDate(date)) return fail(400, { error: "date must be a real YYYY-MM-DD date" });
    const startedAt = localToUtcIso(date, field("time"), locals.settings.tz);
    if (startedAt == null) return fail(400, { error: "time must look like HH:MM (00:00-23:59)" });

    const distanceInput = field("distance");
    const km = parseKmInput(distanceInput);
    let distanceM = km == null ? 0 : Math.round(km * 1000);
    if (km == null || distanceM < 100 || distanceM > 500_000) {
      return fail(400, { error: "distance must be between 0.1 and 500 km" });
    }
    // The field defaults to the two-decimal display value; an untouched field
    // must not silently round a metre-precision stored distance.
    const originalM = Number(field("original_distance_m"));
    if (Number.isInteger(originalM) && originalM > 0 && distanceInput.trim() === fmtKm(originalM)) {
      distanceM = originalM;
    }

    const duration = parseTimeInput(field("duration"));
    if (duration == null || duration <= 0) {
      return fail(400, { error: "duration must be at least a second" });
    }

    const title = field("title").trim();
    if (title.length > MAX_TITLE) {
      return fail(400, { error: `title must be at most ${MAX_TITLE} characters` });
    }
    const notes = field("notes").trim();
    if (notes.length > MAX_NOTES) {
      return fail(400, { error: `notes must be at most ${MAX_NOTES} characters` });
    }

    // Only ids the form offered are accepted, so a hand-made POST cannot
    // point a run at a shoe that does not exist.
    let shoeId: number | null = null;
    const rawShoe = field("shoe");
    if (rawShoe !== "") {
      const candidate = Number(rawShoe);
      if (
        !Number.isInteger(candidate) ||
        !(await shoes(locals.db)).some((s) => s.id === candidate)
      ) {
        return fail(400, { error: "unknown shoe" });
      }
      shoeId = candidate;
    }

    const tags = normalizeTags([
      ...form.getAll("tags").filter((v): v is string => typeof v === "string"),
      ...parseTagInput(field("new_tags")),
    ]);

    const updated = await updateRun(locals.db, id, {
      started_at: startedAt,
      duration_s: duration,
      distance_m: distanceM,
      title: title === "" ? null : title,
      notes: notes === "" ? null : notes,
      isRace: field("race") === "1",
      shoeId,
      tags,
    });
    if (!updated) throw error(404, "not found");

    throw redirect(303, `/runs/${id}`);
  },
};
