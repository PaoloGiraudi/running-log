import type { RunListItem, RunView } from "./types";
import { fmtDuration, fmtKm, fmtPace } from "./format";
import { localDate, localTime } from "./tz";

/** Map a run row to display-ready strings in the given timezone. */
export function toRunView(r: RunListItem, tz: string): RunView {
  return {
    id: r.id,
    date: localDate(r.started_at, tz),
    time: localTime(r.started_at, tz),
    title: r.title?.trim() || "(untitled)",
    distance_km: fmtKm(r.distance_m),
    duration: fmtDuration(r.duration_s),
    pace: fmtPace(r.avg_pace_s_per_km),
    is_race: r.is_race === 1,
    tags: r.tags,
    source: r.source,
    shoe: r.shoe_label ?? "-",
  };
}
