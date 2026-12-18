// Title generation contract: day/time-of-day come from DISPLAY_TZ, the
// distance string never carries a trailing ".0", every template is reachable,
// and no two templates collapse into the same title for the same run.

import { test } from "node:test";
import assert from "node:assert/strict";
import { generateTitle } from "../src/worker.js";

const TZ = "Europe/Berlin";

// Synthetic recent run (CET, UTC+1 in November): Sunday 15:50 in Berlin.
const START = "2026-11-15T14:50:05.841Z";
const DIST = 7164; // -> "easy" bucket, 7.2k

/** generateTitle with the rng pinned to one value. */
const pick = (r) => generateTitle(START, DIST, TZ, () => r);

// ---------------------------------------------------------------------------
// Template selection (weights [4,3,2,1,1,1,1,1,1], total 15)
// ---------------------------------------------------------------------------

void test("rng 0 picks the day + distance template", () => {
  assert.equal(pick(0), "Sunday 7.2k");
});

void test("every template is reachable across the rng range", () => {
  const expected = new Set([
    "Sunday 7.2k",
    "Afternoon 7.2k",
    "Sunday afternoon 7.2k",
    "Sunday run",
    "Afternoon run",
    "Easy Sunday run",
    "Sunday afternoon run",
    "Easy afternoon run",
    "Sunday easy run",
  ]);
  const seen = new Set();
  for (let i = 0; i <= 1500; i++) seen.add(pick(i / 1500));
  assert.deepEqual(
    [...seen].sort((a, b) => a.localeCompare(b)),
    [...expected].sort((a, b) => a.localeCompare(b)),
  );
});

// ---------------------------------------------------------------------------
// Distance formatting (always through the distance templates)
// ---------------------------------------------------------------------------

void test("distance formatting never shows a trailing .0", () => {
  const cases = [
    [5000, "5k"], // exact
    [8043, "8k"], // was "8.0k" with the old toFixed(1) logic
    [4996, "5k"], // rounds up, no ".0"
    [4947, "4.9k"],
    [12764, "12.8k"],
    [21097, "21.1k"], // half marathon
  ];
  for (const [m, expect] of cases) {
    assert.equal(
      generateTitle(START, m, TZ, () => 0),
      `Sunday ${expect}`,
    );
  }
});

// ---------------------------------------------------------------------------
// Day of week and time of day use DISPLAY_TZ, not UTC
// ---------------------------------------------------------------------------

void test("day of week and time of day follow the display timezone", () => {
  // 23:30 UTC is already Monday 00:30 in Berlin: the UTC day would be wrong.
  assert.equal(
    generateTitle("2026-11-15T23:30:00Z", DIST, TZ, () => 0),
    "Monday 7.2k",
  );
  assert.equal(
    generateTitle("2026-11-15T23:30:00Z", DIST, TZ, () => 0.4),
    "Night 7.2k",
  );
});

void test("time-of-day buckets in the display timezone", () => {
  // Berlin is CET (UTC+1) on these November dates.
  const cases = [
    ["2026-11-15T03:59:00Z", "Night"], // 04:59 Berlin
    ["2026-11-15T04:00:00Z", "Morning"], // 05:00 Berlin
    ["2026-11-15T10:59:00Z", "Morning"], // 11:59 Berlin
    ["2026-11-15T11:00:00Z", "Afternoon"], // 12:00 Berlin
    ["2026-11-15T15:59:00Z", "Afternoon"], // 16:59 Berlin
    ["2026-11-15T16:00:00Z", "Evening"], // 17:00 Berlin
    ["2026-11-15T19:59:00Z", "Evening"], // 20:59 Berlin
    ["2026-11-15T20:00:00Z", "Night"], // 21:00 Berlin
  ];
  for (const [iso, expect] of cases) {
    assert.equal(
      generateTitle(iso, DIST, TZ, () => 0.4),
      `${expect} 7.2k`,
    );
  }
});

// ---------------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------------

void test("titles are capitalized and single-spaced", () => {
  for (let i = 0; i <= 150; i++) {
    const title = pick(i / 150);
    assert.match(title, /^[A-Z]/);
    assert.equal(title, title.replace(/\s+/g, " ").trim());
  }
});
