// Tiny form-action helpers shared by the write paths (run editor, shoes, PBs).

/** Read a form body once, then fetch trimmed string fields by name. */
export async function readFields(request: Request): Promise<(name: string) => string> {
  const form = await request.formData();
  return (name) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
}

/** 'YYYY-MM-DD' that is also a real calendar date. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  // Date.parse rolls out-of-range days over (2026-02-30 -> March 2), so the
  // parsed date must round-trip through its own ISO form.
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}
