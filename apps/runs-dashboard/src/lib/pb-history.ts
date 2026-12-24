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
