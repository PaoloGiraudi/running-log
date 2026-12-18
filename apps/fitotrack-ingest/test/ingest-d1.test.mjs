// Ingest worker + D1 binding contract.
//
// The worker binds one prepared statement to `env.DB`. This test drives the
// real handler with a fake D1 binding so the auth gate, the filter, the dedup
// contract (meta.changes) and the exact bound columns stay covered without a
// network or a database.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import worker from "../src/worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GPX = readFileSync(path.join(__dirname, "fixtures", "synthetic-short.gpx"), "utf8");

const TOKEN = "test-endpoint-token";

/** Minimal D1 stub: records run inserts plus reads for the default shoe. */
function fakeDb({ changes = 1, defaultShoe = 2 } = {}) {
  const calls = [];
  const selects = [];
  return {
    calls,
    selects,
    prepare(sql) {
      let boundArgs = [];
      return {
        sql,
        bind(...args) {
          boundArgs = args;
          return this;
        },
        async first() {
          selects.push({ sql, args: boundArgs });
          return sql.includes("is_default = 1") && defaultShoe != null ? { id: defaultShoe } : null;
        },
        async run() {
          calls.push({ sql, args: boundArgs });
          return { meta: { changes }, results: [], success: true };
        },
      };
    },
  };
}

function request(body = GPX, { token = TOKEN, workoutType = "running" } = {}) {
  return new Request(`https://ingest.test/fitotrack/${token}`, {
    method: "POST",
    headers: {
      "FitoTrack-Type": "workout-gpx",
      "FitoTrack-Workout-Type": workoutType,
      "FitoTrack-Timestamp": "1772902932222",
    },
    body,
  });
}

const env = (db) => ({
  ENDPOINT_TOKEN: TOKEN,
  DISPLAY_TZ: "UTC",
  DB: db,
});

void test("stores one row through the D1 binding", async () => {
  const db = fakeDb({ changes: 1 });
  const res = await worker.fetch(request(), env(db));

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.inserted, true);
  assert.equal(body.duplicate, false);
  assert.equal(body.external_id, "fitotrack-1772902932222");

  assert.equal(db.calls.length, 1);
  const [{ sql, args }] = db.calls;
  assert.match(sql, /INSERT INTO runs/);
  // Column order: started_at, duration_s, distance_m, title, source,
  // external_id, shoe_id, shoe_source, gpx, created_at, updated_at.
  assert.equal(args[4], "fitotrack");
  assert.equal(args[5], "fitotrack-1772902932222");
  // The shoe marked default in D1 is the ingest's decision - recorded as such.
  assert.match(db.selects[0].sql, /FROM shoes WHERE is_default = 1/);
  assert.equal(args[6], 2);
  assert.equal(args[7], "ingest", "an ingest-assigned shoe is provenance 'ingest'");
  assert.equal(args[8], GPX, "raw GPX is stored verbatim");
  assert.equal(args[0], body.started_at);
});

void test("reports a retried duplicate when D1 changes nothing", async () => {
  const db = fakeDb({ changes: 0 });
  const res = await worker.fetch(request(), env(db));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.inserted, false);
  assert.equal(body.duplicate, true);
});

void test("rejects a bad token before touching the database", async () => {
  const db = fakeDb();
  const res = await worker.fetch(request(GPX, { token: "nope" }), env(db));
  assert.equal(res.status, 401);
  assert.equal(db.calls.length, 0);
});

void test("ignores non-running workout types without writing", async () => {
  const db = fakeDb();
  const res = await worker.fetch(request(GPX, { workoutType: "hiking" }), env(db));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ignored, true);
  assert.equal(db.calls.length, 0);
});

void test("stores no shoe when the dashboard has no default", async () => {
  const db = fakeDb({ defaultShoe: null });
  const res = await worker.fetch(request(), env(db));
  assert.equal(res.status, 200);
  assert.equal(db.calls[0].args[6], null);
  assert.equal(db.calls[0].args[7], "none");
});
