import { describe, expect, it } from "vite-plus/test";
import { mergePbHistory, pickCurrentPbs, trimPbHistory } from "./pb-history";
import type { CurrentPb } from "./types";

function pb(overrides: Partial<CurrentPb> = {}): CurrentPb {
  return {
    id: 1,
    distance_m: 5000,
    label: "5k",
    time_s: 1500,
    achieved_on: "2026-01-01",
    run_id: null,
    notes: null,
    source: "manual",
    ...overrides,
  };
}

describe("mergePbHistory", () => {
  it("keeps manual rows and only automatic efforts that lower the record", () => {
    const manual = [
      pb({ id: 1, time_s: 1500, achieved_on: "2026-07-02" }),
      pb({ id: 2, time_s: 1600, achieved_on: "2026-02-01", notes: "older" }),
    ];
    const auto = [
      pb({ id: -1, time_s: 1550, achieved_on: "2026-01-01", run_id: 1, source: "auto" }),
      pb({ id: -2, time_s: 1700, achieved_on: "2026-03-01", run_id: 2, source: "auto" }),
      pb({ id: -3, time_s: 1400, achieved_on: "2026-12-23", run_id: 3, source: "auto" }),
    ];
    expect(mergePbHistory(manual, auto).map((row) => [row.id, row.source, row.time_s])).toEqual([
      [-1, "auto", 1550],
      [2, "manual", 1600],
      [1, "manual", 1500],
      [-3, "auto", 1400],
    ]);
  });

  it("does not duplicate an automatic effort that merely ties a manual PB", () => {
    const manual = [pb({ id: 1, time_s: 1500, achieved_on: "2026-07-02" })];
    const auto = [
      pb({ id: -1, time_s: 1500, achieved_on: "2026-12-23", run_id: 3, source: "auto" }),
    ];
    expect(mergePbHistory(manual, auto)).toEqual(manual);
  });
});

describe("pickCurrentPbs", () => {
  it("returns one row per distance and prefers a manual row on ties", () => {
    const rows = [
      pb({ id: 5, distance_m: 10000, label: "10k", time_s: 2898, source: "manual" }),
      pb({ id: 570, distance_m: 10000, label: "10k", time_s: 2898, source: "auto" }),
      pb({ id: 7, distance_m: 5000, time_s: 1400, source: "auto" }),
      pb({ id: 8, distance_m: 5000, time_s: 1500, source: "manual" }),
      pb({ id: 9, distance_m: 1500, label: "1500 m", time_s: 365, source: "auto" }),
    ];
    expect(pickCurrentPbs(rows).map((row) => [row.distance_m, row.id])).toEqual([
      [1500, 9],
      [5000, 7],
      [10000, 5],
    ]);
  });
});

describe("trimPbHistory", () => {
  it("keeps at most three rows, including an older current record and the latest entries", () => {
    const entries = [
      { id: 1, achieved_on: "2026-01-01", current: false },
      { id: 2, achieved_on: "2026-02-01", current: true },
      { id: 3, achieved_on: "2026-03-01", current: false },
      { id: 4, achieved_on: "2026-04-01", current: false },
      { id: 5, achieved_on: "2026-05-01", current: false },
    ];
    expect(trimPbHistory(entries, 3).map((e) => e.id)).toEqual([2, 4, 5]);
  });

  it("leaves short histories untouched", () => {
    const entries = [
      { id: 1, current: false },
      { id: 2, current: true },
    ];
    expect(trimPbHistory(entries, 3)).toEqual(entries);
  });
});
