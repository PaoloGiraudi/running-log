// Display formatting. Run data is formatted server-side so the client never
// needs to know about timezones.

/** meters -> '12.34' km string */
export function fmtKm(m: number, digits = 2): string {
  return (m / 1000).toFixed(digits);
}

/** meters -> '427 m' below 1 km, '1.24 km' above (interval reps are metrical) */
export function fmtDist(m: number): string {
  return m >= 1000 ? `${fmtKm(m)} km` : `${Math.round(m)} m`;
}

/** seconds -> 'H:MM:SS', or 'M:SS' under an hour */
export function fmtDuration(totalS: number): string {
  const s = Math.round(totalS);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? h + ":" : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

/** seconds per km -> `5'32"/km`, matching the v_runs avg_pace style */
export function fmtPace(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "-";
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}'${String(s % 60).padStart(2, "0")}"/km`;
}

/** PB time: 'H:MM:SS' or 'M:SS' (same as fmtDuration, named for call sites) */
export const fmtPbTime = fmtDuration;

/**
 * Distance in kilometres from a free-typed field: '7.2' and '7,2' both parse
 * (a numeric keypad emits the locale's separator). Null for empty/garbage;
 * the 0.1-500 km range check stays at the caller.
 */
export function parseKmInput(raw: string): number | null {
  const trimmed = raw.trim().replace(",", ".");
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * Inverse of fmtPbTime for the PB forms: '57' -> 57 s, '16:57' -> 16 m 57 s,
 * '1:02:03' -> 1 h 2 m 3 s, fractions allowed. Null when unparseable.
 * Two components are M:SS (running convention), three are H:MM:SS.
 */
export function parseTimeInput(raw: string): number | null {
  const m = /^(\d{1,3})(?::(\d{1,2}))?(?::(\d{1,2}))?(?:\.(\d{1,3}))?$/.exec(raw.trim());
  if (!m) return null;
  const [, first, second, third] = m;
  const frac = m[4] ? Number(`0.${m[4]}`) : 0;
  if (third !== undefined) {
    if (Number(second) >= 60 || Number(third) >= 60) return null;
    return Number(first) * 3600 + Number(second) * 60 + Number(third) + frac;
  }
  if (second !== undefined) {
    if (Number(second) >= 60) return null;
    return Number(first) * 60 + Number(second) + frac;
  }
  return Number(first) + frac;
}

function fmtDate(iso: string, options: Intl.DateTimeFormatOptions): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(date);
}

/** 'YYYY-MM-DD' -> 'Sat 8 Nov 2025' (calendar date, no timezone shifting) */
export function fmtDateLabel(iso: string): string {
  return fmtDate(iso, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** 'YYYY-MM-DD' -> '8 Nov 2025' (compact, for tables and metadata lines) */
export function fmtDateShort(iso: string): string {
  return fmtDate(iso, { day: "numeric", month: "short", year: "numeric" });
}

/** 'half marathon' -> 'Half marathon' (display labels, never data) */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
