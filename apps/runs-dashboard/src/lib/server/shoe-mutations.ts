import { executeBatch } from "./db.js";
import type { D1Database } from "./d1.js";
import { isMockMode } from "./mode.js";
import * as mock from "./mock.js";
import type { ShoeCreate, ShoeEdit } from "#lib/types.js";

// The dashboard's only writes to `shoes`. The ingest Worker never touches this
// table, so creating a pair here and correcting it later is the whole story;
// runs are linked through the run editor (shoe_id), never from this module.

export const MAX_SHOE_FIELD = 60;

/** Add a pair to the rotation. Returns the new row id. */
export async function createShoe(db: D1Database, shoe: ShoeCreate): Promise<number> {
  if (isMockMode()) return mock.createShoe(shoe);

  const isDefault = shoe.is_default ? 1 : 0;
  const statements = [];
  if (isDefault) {
    statements.push({ sql: "UPDATE shoes SET is_default = 0 WHERE is_default = 1" });
  }
  statements.push({
    sql: `INSERT INTO shoes (brand, model, nickname, purchased_on, is_default, target_km, notes, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      shoe.brand,
      shoe.model,
      shoe.nickname,
      shoe.purchased_on,
      isDefault,
      shoe.target_km,
      shoe.notes,
      new Date().toISOString(),
    ],
  });
  const results = await executeBatch(db, statements);
  return Number(results[results.length - 1]?.meta?.last_row_id ?? 0);
}

/** Correct a pair; `retired_on` null re-activates it. False when the id is gone. */
export async function updateShoe(db: D1Database, id: number, edit: ShoeEdit): Promise<boolean> {
  if (isMockMode()) return mock.updateShoe(id, edit);

  const isDefault = edit.is_default && !edit.retired_on ? 1 : 0;
  const statements = [];
  if (isDefault) {
    // Clear the previous default only when promoting an existing target. An
    // ordinary metadata edit must not unset another shoe's default. The batch
    // makes clear + update atomic and the partial unique index enforces one.
    statements.push({
      sql: `UPDATE shoes SET is_default = 0
            WHERE is_default = 1 AND id != ?
              AND EXISTS (SELECT 1 FROM shoes WHERE id = ?)`,
      args: [id, id],
    });
  }
  statements.push({
    sql: `UPDATE shoes
          SET brand = ?, model = ?, nickname = ?, purchased_on = ?, retired_on = ?,
              is_default = ?, target_km = ?, notes = ?
          WHERE id = ?`,
    args: [
      edit.brand,
      edit.model,
      edit.nickname,
      edit.purchased_on,
      edit.retired_on,
      isDefault,
      edit.target_km,
      edit.notes,
      id,
    ],
  });
  const results = await executeBatch(db, statements);
  return Number(results[results.length - 1]?.meta?.changes ?? 0) > 0;
}
