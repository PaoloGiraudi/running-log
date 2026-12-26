// PB options for the record/edit forms. Client-safe: imported by the PBs page
// to build the distance select, and by nobody else.

export const STANDARD_PB_DISTANCES: { distance_m: number; label: string }[] = [
  { distance_m: 1500, label: "1500 m" },
  { distance_m: 1609, label: "1 mile" },
  { distance_m: 3000, label: "3000 m" },
  { distance_m: 5000, label: "5k" },
  { distance_m: 10000, label: "10k" },
  { distance_m: 21097, label: "half marathon" },
  { distance_m: 42195, label: "marathon" },
];

/** Label for a tracked standard distance, or null for a custom PB distance. */
export function standardPbLabel(distanceM: number): string | null {
  return STANDARD_PB_DISTANCES.find((d) => d.distance_m === distanceM)?.label ?? null;
}

/** Legacy custom distances kept in the database but hidden from PB displays. */
export const HIDDEN_PB_DISTANCES: ReadonlySet<number> = new Set([15000]);
