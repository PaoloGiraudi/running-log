import type { D1Database } from "./d1.js";
import { execute, queryFirst } from "./db.js";
import { isMockMode } from "./mode.js";
import { isValidTimeZone } from "#lib/tz.js";
import { resolveShoeTargetKm } from "#lib/shoes.js";

// Presentation preferences the Access JWT cannot provide. One row per verified
// email, created on first request. The timezone seeds from Cloudflare's
// geolocation (`request.cf.timezone`) and is editable on /settings.

export interface Settings {
  email: string;
  name: string;
  tz: string;
  shoe_target_km: number;
}

export const DEFAULT_TZ = "UTC";
export const MAX_NAME = 40;

export function defaultName(email: string): string {
  const local = email.split("@")[0]?.trim() ?? "";
  return (local || "owner").slice(0, MAX_NAME);
}

function mapSettings(row: Record<string, unknown>): Settings {
  return {
    email: String(row.email),
    name: String(row.name),
    tz: String(row.tz),
    shoe_target_km: resolveShoeTargetKm(row.shoe_target_km),
  };
}

// Mock mode is selected before any query runs, so this branch must not touch
// D1 at all: a fresh checkout has no local database (the CI E2E run starts
// without one). One row per account, with the same seed rules as the D1 path;
// the lifetime matches the rest of the fixtures (the dev-server process).
const mockRows = new Map<string, Settings>();

function mockSettings(
  email: string,
  suggestedTz?: string,
  suggestedShoeTargetKm?: unknown,
): Settings {
  const existing = mockRows.get(email);
  if (existing) return existing;
  const tz = suggestedTz && isValidTimeZone(suggestedTz) ? suggestedTz : DEFAULT_TZ;
  const row = {
    email,
    name: defaultName(email),
    tz,
    shoe_target_km: resolveShoeTargetKm(suggestedShoeTargetKm),
  };
  mockRows.set(email, row);
  return row;
}

const SELECT = "SELECT email, name, tz, shoe_target_km FROM settings WHERE email = ?";

/**
 * Read the account's settings, creating the row on first sight.
 *
 * `suggestedTz` (from `request.cf.timezone`) and `suggestedShoeTargetKm`
 * (from the deployment's DEFAULT_SHOE_TARGET_KM var) only apply to the initial
 * row; an explicit choice on /settings always wins.
 */
export async function getSettings(
  db: D1Database,
  email: string,
  suggestedTz?: string,
  suggestedShoeTargetKm?: unknown,
): Promise<Settings> {
  if (isMockMode()) return mockSettings(email, suggestedTz, suggestedShoeTargetKm);

  const existing = await queryFirst<Record<string, unknown>>(db, SELECT, email);
  if (existing) return mapSettings(existing);

  // Only accept a real IANA zone: a bad value would throw later in
  // Intl.DateTimeFormat during calendar bucketing.
  const tz = suggestedTz && isValidTimeZone(suggestedTz) ? suggestedTz : DEFAULT_TZ;
  const shoeTargetKm = resolveShoeTargetKm(suggestedShoeTargetKm);

  const now = new Date().toISOString();
  await execute(
    db,
    `INSERT OR IGNORE INTO settings (email, name, tz, shoe_target_km, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    email,
    defaultName(email),
    tz,
    shoeTargetKm,
    now,
    now,
  );

  // Re-read: `INSERT OR IGNORE` makes a concurrent first request harmless.
  const created = await queryFirst<Record<string, unknown>>(db, SELECT, email);
  if (!created) throw new Error("settings row missing after insert");
  return mapSettings(created);
}

export async function updateSettings(
  db: D1Database,
  email: string,
  input: { name: string; tz: string; shoe_target_km: number },
): Promise<void> {
  if (isMockMode()) {
    mockRows.set(email, {
      email,
      name: input.name,
      tz: input.tz,
      shoe_target_km: input.shoe_target_km,
    });
    return;
  }

  await execute(
    db,
    "UPDATE settings SET name = ?, tz = ?, shoe_target_km = ?, updated_at = ? WHERE email = ?",
    input.name,
    input.tz,
    input.shoe_target_km,
    new Date().toISOString(),
    email,
  );
}
