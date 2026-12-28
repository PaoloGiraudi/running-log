import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { ShoeEdit } from "#lib/types.js";
import type { D1Database, D1PreparedStatement, D1Result } from "./d1.js";
import { updateShoe } from "./shoe-mutations.js";

vi.mock("./mode.js", () => ({ isMockMode: () => false }));

// Execute the real mutation SQL against SQLite, behind the narrow D1 interface.
// This covers the non-mock path without requiring a Cloudflare binding.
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
    CREATE TABLE shoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand TEXT NOT NULL,
      model TEXT NOT NULL,
      nickname TEXT,
      purchased_on TEXT,
      retired_on TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      target_km INTEGER,
      notes TEXT,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX idx_shoes_default ON shoes(is_default) WHERE is_default = 1;
    INSERT INTO shoes
      (id, brand, model, nickname, purchased_on, retired_on, is_default, target_km, notes, created_at)
    VALUES
      (1, 'Original', 'Default', NULL, '2026-01-01', NULL, 1, NULL, NULL, '2026-01-01T00:00:00Z'),
      (2, 'Original', 'Other', NULL, '2026-02-01', NULL, 0, 500, NULL, '2026-02-01T00:00:00Z');
  `);
  return { sqlite, db: asD1(sqlite) };
}

function edit(overrides: Partial<ShoeEdit> = {}): ShoeEdit {
  return {
    brand: "Updated",
    model: "Metadata",
    nickname: null,
    purchased_on: "2026-03-01",
    retired_on: null,
    is_default: 0,
    target_km: null,
    notes: "corrected",
    ...overrides,
  };
}

function rows(sqlite: DatabaseSync) {
  return sqlite
    .prepare("SELECT id, brand, model, retired_on, is_default, target_km FROM shoes ORDER BY id")
    .all();
}

describe("updateShoe D1 mutations", () => {
  it("leaves another shoe's default alone during a non-default metadata edit", async () => {
    const { sqlite, db } = fixture();

    await expect(updateShoe(db, 2, edit())).resolves.toBe(true);

    expect(rows(sqlite)).toEqual([
      {
        id: 1,
        brand: "Original",
        model: "Default",
        retired_on: null,
        is_default: 1,
        target_km: null,
      },
      {
        id: 2,
        brand: "Updated",
        model: "Metadata",
        retired_on: null,
        is_default: 0,
        target_km: null,
      },
    ]);
  });

  it("clears the previous default when the edited shoe becomes default", async () => {
    const { sqlite, db } = fixture();

    await expect(updateShoe(db, 2, edit({ is_default: 1 }))).resolves.toBe(true);

    expect(rows(sqlite)).toEqual([
      {
        id: 1,
        brand: "Original",
        model: "Default",
        retired_on: null,
        is_default: 0,
        target_km: null,
      },
      {
        id: 2,
        brand: "Updated",
        model: "Metadata",
        retired_on: null,
        is_default: 1,
        target_km: null,
      },
    ]);
  });

  it("allows explicitly unsetting the current default", async () => {
    const { sqlite, db } = fixture();

    await expect(updateShoe(db, 1, edit())).resolves.toBe(true);

    expect(rows(sqlite)).toEqual([
      {
        id: 1,
        brand: "Updated",
        model: "Metadata",
        retired_on: null,
        is_default: 0,
        target_km: null,
      },
      {
        id: 2,
        brand: "Original",
        model: "Other",
        retired_on: null,
        is_default: 0,
        target_km: 500,
      },
    ]);
  });

  it("retires and unsets the current default even when default remains checked", async () => {
    const { sqlite, db } = fixture();

    await expect(
      updateShoe(db, 1, edit({ is_default: 1, retired_on: "2026-12-18" })),
    ).resolves.toBe(true);

    expect(rows(sqlite)).toEqual([
      {
        id: 1,
        brand: "Updated",
        model: "Metadata",
        retired_on: "2026-12-18",
        is_default: 0,
        target_km: null,
      },
      {
        id: 2,
        brand: "Original",
        model: "Other",
        retired_on: null,
        is_default: 0,
        target_km: 500,
      },
    ]);
  });

  it("stores a per-shoe target and clears it back to the account default", async () => {
    const { sqlite, db } = fixture();

    await expect(updateShoe(db, 2, edit({ target_km: 450 }))).resolves.toBe(true);
    expect(rows(sqlite).find((row) => row.id === 2)).toMatchObject({ target_km: 450 });

    await expect(updateShoe(db, 2, edit({ target_km: null }))).resolves.toBe(true);
    expect(rows(sqlite).find((row) => row.id === 2)).toMatchObject({ target_km: null });
  });

  it("does not unset the default when promoting a missing shoe", async () => {
    const { sqlite, db } = fixture();

    await expect(updateShoe(db, 999, edit({ is_default: 1 }))).resolves.toBe(false);

    expect(rows(sqlite)).toEqual([
      {
        id: 1,
        brand: "Original",
        model: "Default",
        retired_on: null,
        is_default: 1,
        target_km: null,
      },
      {
        id: 2,
        brand: "Original",
        model: "Other",
        retired_on: null,
        is_default: 0,
        target_km: 500,
      },
    ]);
  });
});
