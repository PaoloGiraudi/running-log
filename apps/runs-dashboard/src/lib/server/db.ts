import { env } from "cloudflare:workers";
import type { D1Database } from "./d1.js";

// Thin D1 helpers. The binding comes from `cloudflare:workers`, which the
// Cloudflare adapter wires in both `vp dev` (wrangler's platform proxy over
// .wrangler/state and .env) and the deployed Worker. There is no module-level
// client and no connection to manage.
//
// Local dev uses the same code against the local D1 database created by
// `pnpm run setup`.

/** Resolve the D1 binding, failing loudly when the deploy is misconfigured. */
export function requireDb(): D1Database {
  const db = env.DB;
  if (!db) {
    throw new Error(
      "D1 binding 'DB' is missing. Run `pnpm run setup` from the repo root, then retry. " +
        "For a deployed Worker, check d1_databases in apps/runs-dashboard/wrangler.jsonc.",
    );
  }
  return db;
}

function statement(db: D1Database, sql: string, args: unknown[]) {
  return args.length ? db.prepare(sql).bind(...args) : db.prepare(sql);
}

/** All rows for a query. */
export async function queryAll<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...args: unknown[]
): Promise<T[]> {
  const { results } = await statement(db, sql, args).all<T>();
  return results ?? [];
}

/** First row, or null. */
export async function queryFirst<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...args: unknown[]
): Promise<T | null> {
  return statement(db, sql, args).first<T>();
}

/** Execute a write; returns the number of affected rows. */
export async function execute(db: D1Database, sql: string, ...args: unknown[]): Promise<number> {
  const result = await statement(db, sql, args).run();
  return result.meta?.changes ?? 0;
}

/** Execute an INSERT; returns the new row's id (D1 reports last_row_id). */
export async function insertRow(db: D1Database, sql: string, ...args: unknown[]): Promise<number> {
  const result = await statement(db, sql, args).run();
  return Number(result.meta?.last_row_id ?? 0);
}

export interface Statement {
  sql: string;
  args?: unknown[];
}

/**
 * Execute several writes atomically (D1 runs a batch in one transaction). Used
 * by the run editor so a half-applied tag set can never be visible.
 */
export async function executeBatch(db: D1Database, statements: Statement[]) {
  if (statements.length === 0) return [];
  return db.batch(
    statements.map((s) => (s.args?.length ? db.prepare(s.sql).bind(...s.args) : db.prepare(s.sql))),
  );
}
