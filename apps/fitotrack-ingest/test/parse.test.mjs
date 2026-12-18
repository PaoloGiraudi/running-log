// Parser self-test: run parseGpx on synthetic fixture GPX files and confirm it
// reproduces the expected started_at / duration_s / distance_m. The fixtures
// are generated loops around the origin (clearly not real routes) plus a
// synthetic FitoTrack export with a pause.
//
// Run with:
//   npm test   (from apps/fitotrack-ingest/)  OR
//   node --test test/parse.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseGpx } from "../src/gpx.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIX_DIR = path.join(__dirname, "fixtures");

// Expected values for the synthetic fixtures, keyed by GPX filename stem.
const EXPECTED = {
  // short synthetic loop (~2.0 km)
  "synthetic-short": {
    started_at: "2026-01-10T08:00:00.000Z",
    duration_s: 780,
    distance_m: 2015,
  },
  // medium synthetic loop (~5.0 km)
  "synthetic-medium": {
    started_at: "2026-02-14T09:15:00.000Z",
    duration_s: 1500,
    distance_m: 5016,
  },
  // long synthetic loop (~12.3 km)
  "synthetic-long": {
    started_at: "2026-03-21T07:30:00.000Z",
    duration_s: 3600,
    distance_m: 12237,
  },
};

// FitoTrack runs: the Workout(...) metadata's activeDuration (pause-excluded
// timer time) must win over the raw first-to-last trackpoint span.
const FITOTRACK_EXPECTED = {
  // raw trackpoint span is 1203s; activeDuration says 600s
  "fitotrack-paused": {
    started_at: "2025-11-05T07:00:00.000Z",
    duration_s: 600,
    distance_m: 1799,
  },
};

const gpxFiles = readdirSync(FIX_DIR).filter(
  (f) => f.endsWith(".gpx") && f !== "fitotrack-paused.gpx",
);

// `node:test` schedules each top-level test itself, so the returned promise is
// intentionally not awaited; `void` keeps the type-aware lint quiet.
void test(`parseGpx reproduces values for ${gpxFiles.length} synthetic fixture GPX files (within 1m / 1s)`, () => {
  let checked = 0;
  for (const f of gpxFiles) {
    const ext = f.replace(/\.gpx$/, "");
    const expected = EXPECTED[ext];
    assert.ok(expected, `${f}: no expected entry in this test's EXPECTED map`);
    const xml = readFileSync(path.join(FIX_DIR, f), "utf8");
    const got = parseGpx(xml);

    assert.equal(got.started_at, expected.started_at, `${f}: started_at mismatch`);
    // distances should match exactly (same WGS84 Vincenty formula); allow 1m
    // slack for any float-ordering differences.
    assert.ok(
      Math.abs(got.distance_m - expected.distance_m) <= 1,
      `${f}: distance_m ${got.distance_m} != ${expected.distance_m}`,
    );
    assert.equal(got.duration_s, expected.duration_s, `${f}: duration_s mismatch`);
    checked++;
  }
  assert.ok(checked > 0, "no GPX fixtures cross-checked");
  // eslint-disable-next-line no-console
  console.log(`  cross-checked ${checked} gpx fixtures`);
});

void test("parseGpx prefers FitoTrack activeDuration over trackpoint span", () => {
  const xml = readFileSync(path.join(FIX_DIR, "fitotrack-paused.gpx"), "utf8");
  const got = parseGpx(xml);
  const expected = FITOTRACK_EXPECTED["fitotrack-paused"];
  assert.equal(got.started_at, expected.started_at);
  assert.equal(got.duration_s, expected.duration_s, "activeDuration must be used");
  assert.ok(Math.abs(got.distance_m - expected.distance_m) <= 1);
});

// Inline GPX: 4 points, a 195s stationary gap in the middle (no trackpoints
// logged while paused, like FitoTrack). Default parse keeps the raw span;
// movingTime subtracts the pause.
const PAUSED_GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="FitoTrack" version="1.1">
  <trk><trkseg>
    <trkpt lat="0" lon="0"><time>2026-09-02T14:46:44Z</time></trkpt>
    <trkpt lat="0.001" lon="0"><time>2026-09-02T14:46:45Z</time></trkpt>
    <trkpt lat="0.002" lon="0"><time>2026-09-02T14:50:00Z</time></trkpt>
    <trkpt lat="0.003" lon="0"><time>2026-09-02T14:50:01Z</time></trkpt>
  </trkseg></trk>
</gpx>`;

void test("parseGpx with movingTime subtracts recording gaps", () => {
  // span = 14:50:01 - 14:46:44 = 197s; the 195s gap (running -> stationary ->
  // running) is a pause. Default keeps the raw span.
  assert.equal(parseGpx(PAUSED_GPX).duration_s, 197);
  // Moving time counts only actual movement: the 1s run before the gap, the
  // 1s trailing step that produced the post-gap point, and the 1s run after
  // (the 194s standstill in the middle is excluded).
  assert.equal(parseGpx(PAUSED_GPX, { movingTime: true }).duration_s, 3);
});

void test("parseGpx movingTime still prefers activeDuration metadata", () => {
  const xml = readFileSync(path.join(FIX_DIR, "fitotrack-paused.gpx"), "utf8");
  assert.equal(parseGpx(xml, { movingTime: true }).duration_s, 600);
});
