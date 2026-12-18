import { executeBatch, queryAll, type Statement } from "./db.js";
import type { D1Database } from "./d1.js";
import { isMockMode } from "./mode.js";
import * as mock from "./mock.js";
import { MAX_TAGS_PER_RUN, normalizeTag } from "#lib/tags.js";
import type { TagCount } from "#lib/types.js";

// Tags are labels on a run (see migrations/runs/0006_tags.sql). Reads are
// exposed here so both the list/detail pages and the filters share one shape;
// the only write is replacing one run's complete tag set.

/** Tag names per run id, alphabetical. Runs without tags are omitted. */
export async function tagsForRuns(
  db: D1Database,
  runIds: number[],
): Promise<Map<number, string[]>> {
  if (runIds.length === 0) return new Map();
  if (isMockMode()) return mock.tagsForRuns(runIds);

  const placeholders = runIds.map(() => "?").join(", ");
  const rows = await queryAll<{ run_id: number; name: string }>(
    db,
    `SELECT rt.run_id, t.name
     FROM run_tags rt JOIN tags t ON t.id = rt.tag_id
     WHERE rt.run_id IN (${placeholders})
     ORDER BY t.name`,
    ...runIds,
  );

  const out = new Map<number, string[]>();
  for (const row of rows) {
    const id = Number(row.run_id);
    const list = out.get(id);
    if (list) list.push(row.name);
    else out.set(id, [row.name]);
  }
  return out;
}

/** Every tag with its run count, most used first. */
export async function allTags(db: D1Database): Promise<TagCount[]> {
  if (isMockMode()) return mock.allTags();
  const rows = await queryAll<{ name: string; runs: number }>(
    db,
    `SELECT t.name AS name, COUNT(rt.run_id) AS runs
     FROM tags t LEFT JOIN run_tags rt ON rt.tag_id = t.id
     GROUP BY t.id
     ORDER BY runs DESC, t.name`,
  );
  return rows.map((r) => ({ name: r.name, runs: Number(r.runs) }));
}

/**
 * Replace one run's tags, creating any new names. Runs as a single D1 batch so
 * the run never shows a half-applied set, then prunes tags that no longer
 * label anything.
 */
export async function setRunTags(db: D1Database, runId: number, names: string[]): Promise<void> {
  const tags = [...new Set(names.map(normalizeTag).filter((n): n is string => n !== null))].slice(
    0,
    MAX_TAGS_PER_RUN,
  );

  if (isMockMode()) {
    await mock.setRunTags(runId, tags);
    return;
  }

  const now = new Date().toISOString();
  const statements: Statement[] = [{ sql: "DELETE FROM run_tags WHERE run_id = ?", args: [runId] }];
  for (const name of tags) {
    statements.push({
      sql: "INSERT OR IGNORE INTO tags (name, created_at) VALUES (?, ?)",
      args: [name, now],
    });
    statements.push({
      sql: `INSERT OR IGNORE INTO run_tags (run_id, tag_id)
            SELECT ?, id FROM tags WHERE name = ?`,
      args: [runId, name],
    });
  }
  // A tag nobody uses would linger in the filter dropdown forever.
  statements.push({
    sql: "DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM run_tags)",
    args: [],
  });

  await executeBatch(db, statements);
}
