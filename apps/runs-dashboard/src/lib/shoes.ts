export const DEFAULT_SHOE_TARGET_KM = 700;
export const MIN_SHOE_TARGET_KM = 50;
export const MAX_SHOE_TARGET_KM = 5000;

/**
 * Parse an optional shoe target input. Empty means "inherit the account
 * default" (null); an invalid value returns undefined.
 */
export function parseShoeTargetKm(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < MIN_SHOE_TARGET_KM || value > MAX_SHOE_TARGET_KM) {
    return undefined;
  }
  return value;
}

/** Resolve a stored/default value, falling back when it is malformed. */
export function resolveShoeTargetKm(value: unknown): number {
  const number = Number(value);
  return Number.isInteger(number) && number >= MIN_SHOE_TARGET_KM && number <= MAX_SHOE_TARGET_KM
    ? number
    : DEFAULT_SHOE_TARGET_KM;
}
