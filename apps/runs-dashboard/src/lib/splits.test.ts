// Splits table formatting: per-split time, cumulative time, pace bars and the
// footer totals. Pure functions, so this is plain data in / data out.

import { describe, expect, it } from "vite-plus/test";
import { parseSplitsInput, splitTableFromGpx, splitTableFromStored } from "./splits";
import type { Split } from "./runmath";

function split(
  dist_m: number,
  time_s: number,
  cum_s: number,
  ele_gain_m = 0,
  ele_loss_m = 0,
): Split {
  return {
    km: 0,
    dist_m,
    time_s,
    cum_s,
    pace_s_per_km: (time_s / dist_m) * 1000,
    ele_gain_m,
    ele_loss_m,
  };
}

describe("splitTableFromGpx", () => {
  it("shows split time, cumulative time and the total row", () => {
    const t = splitTableFromGpx(
      [split(1000, 300, 300), split(1000, 320, 620), split(500, 170, 790)],
      false,
    );

    expect(t.rows.map((r) => r.km)).toEqual(["1", "2", "2.50"]);
    expect(t.rows.map((r) => r.time)).toEqual(["5:00", "5:20", "2:50"]);
    expect(t.rows.map((r) => r.total)).toEqual(["5:00", "10:20", "13:10"]);
    expect(t.rows[2].pace).toBe("5'40\"/km");
    expect(t.totalDistance).toBe("2.50");
    expect(t.totalTime).toBe("13:10");
    expect(t.avgPace).toBe("5'16\"/km");
    expect(t.gain).toBeNull();
    expect(t.loss).toBeNull();
  });

  it("sizes pace bars against the fastest split and marks extremes", () => {
    const t = splitTableFromGpx(
      [split(1000, 400, 400), split(1000, 200, 600), split(1000, 400, 1000)],
      false,
    );

    expect(t.rows[1].paceRatio).toBe(1);
    expect(t.rows[0].paceRatio).toBeCloseTo(0.5);
    expect(t.rows[1].fastest).toBe(true);
    expect(t.rows[0].fastest).toBe(false);
    expect(t.rows[0].slowest).toBe(true);
  });

  it("does not flag extremes when the spread is interpolation noise", () => {
    const t = splitTableFromGpx(
      [split(1000, 300, 300), split(1000, 300.3, 600.3), split(1000, 300.2, 900.5)],
      false,
    );
    expect(t.rows.some((r) => r.fastest || r.slowest)).toBe(false);
  });

  it("adds ascent and descent per split and in the total row", () => {
    const t = splitTableFromGpx(
      [split(1000, 300, 300, 12.4, 2.2), split(1000, 300, 600, 0.4, 8.1)],
      true,
    );

    expect(t.rows.map((r) => r.gain)).toEqual(["12 m", "0 m"]);
    expect(t.rows.map((r) => r.loss)).toEqual(["2 m", "8 m"]);
    expect(t.gain).toBe("13 m");
    expect(t.loss).toBe("10 m");
  });

  it("returns an empty table for no splits", () => {
    const t = splitTableFromGpx([], false);
    expect(t.rows).toEqual([]);
    expect(t.totalDistance).toBe("0.00");
    expect(t.totalTime).toBe("0:00");
  });
});

describe("splitTableFromStored", () => {
  it("turns cumulative markers into per-segment rows", () => {
    const t = splitTableFromStored([
      { km: 5, time_s: 1500 },
      { km: 10, time_s: 3050 },
    ]);

    expect(t.rows.map((r) => r.km)).toEqual(["5", "10"]);
    expect(t.rows.map((r) => r.time)).toEqual(["25:00", "25:50"]);
    expect(t.rows.map((r) => r.total)).toEqual(["25:00", "50:50"]);
    expect(t.rows[0].pace).toBe("5'00\"/km");
    expect(t.rows[1].pace).toBe("5'10\"/km");
    expect(t.totalDistance).toBe("10.00");
    expect(t.totalTime).toBe("50:50");
    expect(t.gain).toBeNull();
    expect(t.rows.every((r) => r.gain === "-" && r.loss === "-")).toBe(true);
  });
});

describe("parseSplitsInput", () => {
  it("parses cumulative markers, one per line", () => {
    expect(parseSplitsInput("1 5:45\n2 11:30\n5 29:00\n", 5.2)).toEqual([
      { km: 1, time_s: 345 },
      { km: 2, time_s: 690 },
      { km: 5, time_s: 1740 },
    ]);
  });

  it("accepts fractional kilometers and H:MM:SS times", () => {
    expect(parseSplitsInput("0.5 2:50\n21.1 1:02:03", 42.195)).toEqual([
      { km: 0.5, time_s: 170 },
      { km: 21.1, time_s: 3723 },
    ]);
  });

  it("empty input is no splits", () => {
    expect(parseSplitsInput("", 10)).toEqual([]);
    expect(parseSplitsInput("  \n \n", 10)).toEqual([]);
  });

  it("rejects malformed lines, bad times, and non-increasing sequences", () => {
    expect(parseSplitsInput("5k 29:00", 10)).toBeNull();
    expect(parseSplitsInput("5", 10)).toBeNull();
    expect(parseSplitsInput("5 zz:00", 10)).toBeNull();
    expect(parseSplitsInput("3 29:00\n2 28:00", 10)).toBeNull(); // km goes back
    expect(parseSplitsInput("1 29:00\n2 28:00", 10)).toBeNull(); // time goes back
    expect(parseSplitsInput("11 29:00", 10)).toBeNull(); // past the run distance
  });
});
