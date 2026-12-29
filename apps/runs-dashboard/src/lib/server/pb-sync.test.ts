import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { D1Database, D1PreparedStatement, D1Result } from "./d1.js";
import { isRunNumericallyCorrected, syncPendingRunPbs } from "./pb-sync.js";

vi.mock("./mode.js", () => ({ isMockMode: () => false }));

function asD1(sqlite: DatabaseSync): D1Database {
  return {
    prepare(query: string): D1PreparedStatement {
      const statement = sqlite.prepare(query);
      let args: SQLInputValue[] = [];
      const prepared: D1PreparedStatement = {
        bind(...values: unknown[]) {
          args = values as SQLInputValue[];
          return prepared;
        },
        async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
          const results = statement.all(...args) as unknown as T[];
          return { results, success: true, meta: {} };
        },
        async first<T = unknown>(): Promise<T | null> {
          return (statement.get(...args) as unknown as T | undefined) ?? null;
        },
        async run(): Promise<D1Result<never>> {
          const result = statement.run(...args);
          return {
            results: [],
            success: true,
            meta: {
              changes: Number(result.changes),
              last_row_id: Number(result.lastInsertRowid),
            },
          };
        },
      };
      return prepared;
    },
    async batch<T = Record<string, unknown>>(
      statements: D1PreparedStatement[],
    ): Promise<D1Result<T>[]> {
      sqlite.exec("BEGIN");
      try {
        const results: D1Result<T>[] = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const databases: DatabaseSync[] = [];
afterEach(() => {
  for (const sqlite of databases.splice(0)) sqlite.close();
});

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  databases.push(sqlite);
  sqlite.exec(`
    CREATE TABLE runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL,
      distance_m INTEGER NOT NULL,
      duration_s INTEGER NOT NULL,
      splits TEXT,
      gpx TEXT,
      title TEXT,
      pb_checked_at TEXT
    );
    CREATE TABLE tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL
    );
    CREATE TABLE run_tags (
      run_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL
    );
    CREATE TABLE personal_bests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      distance_m INTEGER NOT NULL,
      label TEXT NOT NULL,
      time_s INTEGER NOT NULL,
      achieved_on TEXT NOT NULL,
      run_id INTEGER,
      notes TEXT,
      created_at TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual'
    );
    CREATE UNIQUE INDEX idx_pbs_auto_run_distance
      ON personal_bests(run_id, distance_m)
      WHERE source = 'auto' AND run_id IS NOT NULL;
  `);
  return { sqlite, db: asD1(sqlite) };
}

describe("syncPendingRunPbs", () => {
  it("records exact manual PBs and split-based efforts, not prorated manual runs", async () => {
    const { sqlite, db } = fixture();
    sqlite
      .prepare(
        `INSERT INTO runs (id, started_at, distance_m, duration_s, splits)
       VALUES (?, ?, ?, ?, ?)`,
      )
      .run(1, "2026-01-01T23:30:00Z", 5000, 1500, null);
    sqlite
      .prepare(
        `INSERT INTO runs (id, started_at, distance_m, duration_s, splits)
       VALUES (?, ?, ?, ?, ?)`,
      )
      .run(2, "2026-02-01T10:00:00Z", 5200, 1341, null);
    sqlite
      .prepare(
        `INSERT INTO runs (id, started_at, distance_m, duration_s, splits)
       VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        3,
        "2026-03-01T10:00:00Z",
        5200,
        1560,
        JSON.stringify([
          { km: 1, time_s: 300 },
          { km: 2, time_s: 600 },
          { km: 3, time_s: 900 },
          { km: 4, time_s: 1200 },
        ]),
      );

    await expect(syncPendingRunPbs(db, "Europe/Stockholm", 10)).resolves.toBe(3);

    const rows = sqlite
      .prepare(
        "SELECT distance_m, label, time_s, achieved_on, run_id, source FROM personal_bests ORDER BY run_id, distance_m",
      )
      .all();
    expect(rows).toEqual([
      {
        distance_m: 5000,
        label: "5k",
        time_s: 1500,
        achieved_on: "2026-01-02",
        run_id: 1,
        source: "auto",
      },
      {
        distance_m: 1500,
        label: "1500 m",
        time_s: 450,
        achieved_on: "2026-03-01",
        run_id: 3,
        source: "auto",
      },
      {
        distance_m: 1609,
        label: "1 mile",
        time_s: 483,
        achieved_on: "2026-03-01",
        run_id: 3,
        source: "auto",
      },
      {
        distance_m: 3000,
        label: "3000 m",
        time_s: 900,
        achieved_on: "2026-03-01",
        run_id: 3,
        source: "auto",
      },
      {
        distance_m: 5000,
        label: "5k",
        time_s: 1500,
        achieved_on: "2026-03-01",
        run_id: 3,
        source: "auto",
      },
    ]);
    const checked = sqlite.prepare("SELECT id, pb_checked_at FROM runs ORDER BY id").all() as {
      id: number;
      pb_checked_at: string | null;
    }[];
    expect(checked.every((r) => r.pb_checked_at != null)).toBe(true);
  });

  it("processes newest runs first and leaves the rest pending", async () => {
    const { sqlite, db } = fixture();
    sqlite.exec(`
      INSERT INTO runs (id, started_at, distance_m, duration_s)
      VALUES (1, '2026-01-01T10:00:00Z', 5000, 1500),
             (2, '2026-02-01T10:00:00Z', 5000, 1400);
    `);

    await expect(syncPendingRunPbs(db, "UTC", 1)).resolves.toBe(1);

    const runs = sqlite.prepare("SELECT id, pb_checked_at FROM runs ORDER BY id").all() as {
      id: number;
      pb_checked_at: string | null;
    }[];
    expect(runs[0].pb_checked_at).toBeNull();
    expect(runs[1].pb_checked_at).not.toBeNull();
    const pbs = sqlite.prepare("SELECT run_id, time_s FROM personal_bests").all();
    expect(pbs).toEqual([{ run_id: 2, time_s: 1400 }]);
  });

  it("skips interval sessions and implausible efforts", async () => {
    const { sqlite, db } = fixture();
    sqlite.exec(`
      INSERT INTO runs (id, started_at, distance_m, duration_s, title)
      VALUES (1, '2026-01-01T10:00:00Z', 5000, 1500, 'Track intervals'),
             (2, '2026-01-02T10:00:00Z', 1500, 175, 'Sprint'),
             (3, '2026-01-03T10:00:00Z', 5000, 1500, 'Normal run'),
             (4, '2026-01-04T10:00:00Z', 5200, 1600, 'Tagged session');
      INSERT INTO tags (id, name) VALUES (1, 'intervals');
      INSERT INTO run_tags (run_id, tag_id) VALUES (4, 1);
    `);

    await expect(syncPendingRunPbs(db, "UTC", 10)).resolves.toBe(4);

    const pbs = sqlite
      .prepare("SELECT run_id, distance_m, time_s FROM personal_bests ORDER BY run_id")
      .all();
    expect(pbs).toEqual([{ run_id: 3, distance_m: 5000, time_s: 1500 }]);
  });

  it("processes at most one pending run per request by default", async () => {
    const { sqlite, db } = fixture();
    for (let id = 1; id <= 10; id++) {
      const day = String(id).padStart(2, "0");
      sqlite
        .prepare(
          `INSERT INTO runs (id, started_at, distance_m, duration_s, title)
           VALUES (?, ?, 5000, 1500, 'Run')`,
        )
        .run(id, `2026-01-${day}T10:00:00Z`);
    }

    await expect(syncPendingRunPbs(db, "UTC")).resolves.toBe(1);
    const pending = sqlite
      .prepare("SELECT COUNT(*) AS n FROM runs WHERE pb_checked_at IS NULL")
      .get() as { n: number };
    expect(pending.n).toBe(9);

    // The backlog drains across subsequent requests, newest first.
    await expect(syncPendingRunPbs(db, "UTC")).resolves.toBe(1);
    const checked = sqlite
      .prepare("SELECT id FROM runs WHERE pb_checked_at IS NOT NULL ORDER BY id DESC")
      .all() as { id: number }[];
    expect(checked).toEqual([{ id: 10 }, { id: 9 }]);
  });

  it("drains the whole backlog when an explicit backfill limit is given", async () => {
    const { sqlite, db } = fixture();
    for (let id = 1; id <= 10; id++) {
      const day = String(id).padStart(2, "0");
      sqlite
        .prepare(
          `INSERT INTO runs (id, started_at, distance_m, duration_s, title)
           VALUES (?, ?, 5000, 1500, 'Run')`,
        )
        .run(id, `2026-01-${day}T10:00:00Z`);
    }

    await expect(syncPendingRunPbs(db, "UTC", Number.POSITIVE_INFINITY)).resolves.toBe(10);
    const pending = sqlite
      .prepare("SELECT COUNT(*) AS n FROM runs WHERE pb_checked_at IS NULL")
      .get() as { n: number };
    expect(pending.n).toBe(0);
  });

  it("leaves manual rows untouched and clears superseded automatic efforts", async () => {
    const { sqlite, db } = fixture();
    sqlite.exec(`
      INSERT INTO runs (id, started_at, distance_m, duration_s, pb_checked_at)
      VALUES (1, '2026-01-01T10:00:00Z', 5000, 1500, 'old');
      INSERT INTO personal_bests
        (distance_m, label, time_s, achieved_on, run_id, notes, created_at, source)
      VALUES (5000, '5k', 1500, '2026-01-01', 1, NULL, 'old', 'auto');
      UPDATE runs SET pb_checked_at = NULL WHERE id = 1;
      UPDATE runs SET duration_s = 1400 WHERE id = 1;
    `);

    await expect(syncPendingRunPbs(db, "UTC", 1)).resolves.toBe(1);

    const pbs = sqlite.prepare("SELECT run_id, time_s, source FROM personal_bests").all();
    expect(pbs).toEqual([{ run_id: 1, time_s: 1400, source: "auto" }]);
  });
});

describe("isRunNumericallyCorrected", () => {
  it("tolerates GPS rounding but detects a human correction", () => {
    expect(isRunNumericallyCorrected(5120, 1341, 5124.7, 1340.8)).toBe(false);
    expect(isRunNumericallyCorrected(5000, 1341, 5124.7, 1340.8)).toBe(true);
    expect(isRunNumericallyCorrected(5120, 1500, 5124.7, 1340.8)).toBe(true);
  });
});
