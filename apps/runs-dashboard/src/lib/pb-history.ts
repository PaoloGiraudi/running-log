// Merge hand-recorded personal_bests rows with automatic efforts found in
// runs. Extracted as a pure function so the history rule is unit-tested
// independently of D1.

import type { CurrentPb } from "./types";

function sortForHistory(a: CurrentPb, b: CurrentPb): number {
  return (
    a.achieved_on.localeCompare(b.achieved_on) ||
    (a.source === b.source ? 0 : a.source === "manual" ? -1 : 1) ||
    a.time_s - b.time_s ||
    a.id - b.id
  );
}

function groupByDistance(rows: CurrentPb[]): Map<number, CurrentPb[]> {
  const groups = new Map<number, CurrentPb[]>();
  for (const row of rows) {
    const group = groups.get(row.distance_m);
    if (group) group.push(row);
    else groups.set(row.distance_m, [row]);
  }
  return groups;
}

/**
 * Pick exactly one current PB per distance. Manual rows win ties over
 * automatic duplicates, then the older row wins for stability.
 */
export function pickCurrentPbs(rows: CurrentPb[]): CurrentPb[] {
  const best = new Map<number, CurrentPb>();
  for (const row of rows) {
    const cur = best.get(row.distance_m);
    const winsTie =
      cur != null &&
      row.time_s === cur.time_s &&
      (row.source === cur.source
        ? row.id < cur.id
        : row.source === "manual" && cur.source === "auto");
    if (!cur || row.time_s < cur.time_s || winsTie) best.set(row.distance_m, row);
  }
  return [...best.values()].sort((a, b) => a.distance_m - b.distance_m);
}

/**
 * Cap a history table to a few rows without ever hiding the current record:
 * keep the current row(s), then fill with the most recent earlier entries.
 */
export function trimPbHistory<T extends { current: boolean }>(entries: T[], max = 3): T[] {
  if (entries.length <= max) return entries;
  const keep = new Set<T>();
  for (const entry of entries) {
    if (entry.current && keep.size < max) keep.add(entry);
  }
  for (let i = entries.length - 1; i >= 0 && keep.size < max; i--) {
    keep.add(entries[i]);
  }
  return entries.filter((entry) => keep.has(entry));
}

/**
 * PB history per distance. Every manual row is kept (a human statement about
 * the record); an automatic effort appears only when it lowered the record at
 * the time it was run, so ordinary runs do not flood the history.
 */
export function mergePbHistory(manual: CurrentPb[], auto: CurrentPb[]): CurrentPb[] {
  const groups = groupByDistance([...manual, ...auto]);
  const out: CurrentPb[] = [];
  for (const distance of [...groups.keys()].sort((a, b) => a - b)) {
    const entries = groups.get(distance)!.sort(sortForHistory);
    let best = Infinity;
    for (const entry of entries) {
      if (entry.source === "auto" && entry.time_s >= best) continue;
      out.push(entry);
      if (entry.time_s < best) best = entry.time_s;
    }
  }
  return out;
}
