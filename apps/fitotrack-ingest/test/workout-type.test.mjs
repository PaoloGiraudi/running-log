import { test } from "node:test";
import assert from "node:assert/strict";
import { isRunningWorkout } from "../src/worker.js";

// `node:test` schedules each top-level test itself, so the returned promise is
// intentionally not awaited; `void` keeps the type-aware lint quiet.

void test("accepts regular running workouts", () => {
  assert.equal(isRunningWorkout("running"), true);
});

void test("accepts track_intervals workouts", () => {
  assert.equal(isRunningWorkout("track_intervals"), true);
});

void test("accepts custom intervals ids from the documented convention", () => {
  assert.equal(isRunningWorkout("intervals"), true);
  assert.equal(isRunningWorkout("intervals3"), true);
  assert.equal(isRunningWorkout("intervalstrength"), true);
});

void test("ignores non-running workout types", () => {
  assert.equal(isRunningWorkout("cycling"), false);
  assert.equal(isRunningWorkout("hiking"), false);
  assert.equal(isRunningWorkout(null), false);
});
