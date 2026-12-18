// Timezone helpers. Everything in the DB is ISO-8601 UTC; all calendar
// bucketing and display happens in the owner's IANA timezone (chosen in the
// setup wizard, stored on users.tz).
//
// Strategy: derive local calendar date strings ('YYYY-MM-DD') per run via
// Intl, then do all grouping on those strings. This avoids SQLite's lack of
// named-timezone support and any reliance on the host's local TZ.

const formatters = new Map<string, Intl.DateTimeFormat>();

function dtf(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("sv-SE", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

function parts(ms: number, tz: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of dtf(tz).formatToParts(new Date(ms))) {
    if (p.type !== "literal") out[p.type] = p.value;
  }
  return out;
}

/** Local calendar date ('YYYY-MM-DD') of a UTC ISO instant. */
export function localDate(isoUtc: string, tz: string): string {
  const p = parts(Date.parse(isoUtc), tz);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Local wall time ('HH:MM') of a UTC ISO instant. */
export function localTime(isoUtc: string, tz: string): string {
  const p = parts(Date.parse(isoUtc), tz);
  return `${p.hour}:${p.minute}`;
}

/** Today's local calendar date. */
export function todayLocal(tz: string): string {
  return localDate(new Date().toISOString(), tz);
}

/** Offset (ms) of the timezone at a given UTC instant: local = utc + offset. */
function tzOffsetMs(utcMs: number, tz: string): number {
  const p = parts(utcMs, tz);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - utcMs;
}

/**
 * UTC milliseconds of local midnight at the start of a local date string.
 * The offset is sampled at local noon to dodge midnight DST transitions.
 */
export function localMidnightUtcMs(dateStr: string, tz: string): number {
  const offset = tzOffsetMs(Date.parse(`${dateStr}T12:00:00Z`), tz);
  return Date.parse(`${dateStr}T00:00:00Z`) - offset;
}

/**
 * UTC ISO instant of a local 'YYYY-MM-DD' + 'HH:MM' wall time in `tz` - the
 * inverse of localDate/localTime, used when a form submits local times (a
 * manual run entry). Two offset passes settle the DST-transition edge.
 * Null when the inputs are not a real calendar date and a valid clock time.
 */
export function localToUtcIso(dateStr: string, timeStr: string, tz: string): string | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr)) return null;
  // Date.parse rolls out-of-range days over (2026-02-30 -> March 2), so a
  // real calendar date must round-trip through its own ISO form.
  const naive = Date.parse(`${dateStr}T${timeStr}:00Z`);
  if (Number.isNaN(naive) || new Date(naive).toISOString().slice(0, 10) !== dateStr) {
    return null;
  }
  let utcMs = naive;
  for (let i = 0; i < 2; i++) {
    utcMs = naive - tzOffsetMs(utcMs, tz);
  }
  return new Date(utcMs).toISOString();
}

/** Add days to a 'YYYY-MM-DD' string (pure date math, no timezone). */
export function addDays(dateStr: string, days: number): string {
  return new Date(Date.parse(`${dateStr}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

/** Shift a 'YYYY-MM' string by n months (pure date math, no timezone). */
export function addMonths(ym: string, n: number): string {
  const d = new Date(Date.parse(`${ym}-15T00:00:00Z`));
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

/** Number of calendar days in a given 'YYYY-MM' (pure date math). */
export function daysInMonth(ym: string): number {
  const d = new Date(Date.parse(`${ym}-15T00:00:00Z`));
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

/** Monday of the week containing a local date string. */
export function mondayOf(dateStr: string): string {
  const dow = new Date(Date.parse(`${dateStr}T00:00:00Z`)).getUTCDay();
  return addDays(dateStr, -((dow + 6) % 7));
}

/** True when `tz` is an IANA zone the runtime understands. */
export function isValidTimeZone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
