import { describe, expect, it } from "vite-plus/test";
import { mergePbHistory } from "./pb-history";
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
