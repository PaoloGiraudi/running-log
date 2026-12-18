// Default title for a run logged by hand.
//
// The ingest Worker generates a varied title from the start time and distance
// (`generateTitle` in apps/fitotrack-ingest/src/worker.js). A manual entry has
// no recorder to do that, so the form pre-fills the same dominant template -
// "Sunday 7.2k", or "Sunday run" until a distance is typed - and the action
// falls back to it when the field is submitted empty. Deterministic on
// purpose: a preview that changed on every keystroke would be noise.

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** 'YYYY-MM-DD' -> 'Saturday'. Empty for an unparseable date. */
export function weekdayName(dateStr: string): string {
  const ms = Date.parse(`${dateStr}T12:00:00Z`);
  return Number.isNaN(ms) ? "" : WEEKDAYS[new Date(ms).getUTCDay()];
}

/** Default title: the weekday plus the distance in km, at most one decimal. */
export function autoRunTitle(dateStr: string, distanceKm: number | null): string {
  const day = weekdayName(dateStr);
  if (day === "") return "";
  if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return `${day} run`;
  }
  const km = Math.round(distanceKm * 10) / 10;
  return `${day} ${km}k`;
}
