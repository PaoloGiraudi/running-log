// Tag helpers shared by the run editor (client and server) and its tests.
//
// Tags are free-form labels on a run: `race`, `treadmill`, `commute`.
// They replace per-feature boolean columns: a new kind of run is data, not a
// migration. Names are normalized so `Race`, ` race ` and `race` are the
// same tag, and the tags table is UNIQUE COLLATE NOCASE.

export const MAX_TAG_LENGTH = 24;
export const MAX_TAGS_PER_RUN = 8;

// Letters, numbers, spaces, dash and underscore. Keeps names readable in a
// badge and safe in a URL query (`?tag=...`). Commas are the input separator.
const TAG_PATTERN = /^[\p{L}\p{N} _-]+$/u;

/** Normalize one tag, or null when it is empty or not a valid tag. */
export function normalizeTag(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ").toLowerCase();
  if (name.length === 0 || name.length > MAX_TAG_LENGTH) return null;
  if (!TAG_PATTERN.test(name)) return null;
  return name;
}

/**
 * Parse the comma-separated free-text field from the run editor. Invalid
 * entries are dropped (an empty field means "no new tags"), duplicates are
 * collapsed, and the result is capped at MAX_TAGS_PER_RUN.
 */
export function parseTagInput(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const name = normalizeTag(part);
    if (!name || out.includes(name)) continue;
    out.push(name);
    if (out.length === MAX_TAGS_PER_RUN) break;
  }
  return out;
}

/** Clean a complete tag set coming from the editor's checkboxes + text field. */
export function normalizeTags(raw: string[]): string[] {
  const out: string[] = [];
  for (const value of raw) {
    const name = normalizeTag(value);
    if (!name || out.includes(name)) continue;
    out.push(name);
    if (out.length === MAX_TAGS_PER_RUN) break;
  }
  return out;
}
