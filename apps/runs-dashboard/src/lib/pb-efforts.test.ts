import { describe, expect, it } from "vite-plus/test";
import type { GpxPoint } from "./gpx";
import {
  effortsArePlausible,
  fastestEffortsFromPath,
  fastestEffortsFromStoredRun,
  fastestEffortsFromTrack,
} from "./pb-efforts";

const M_PER_DEG = 111_132.95;

function points(legs: { meters: number; paceS: number }[], gapAfter?: number): GpxPoint[] {
  let t = 1_700_000_000_000;
  let m = 0;
  const mk = (): GpxPoint => ({
    lat: 45 + m / M_PER_DEG,
    lon: 9,
    ele: null,
    tMs: t,
    speedMs: null,
  });
  const pts: GpxPoint[] = [mk()];
  for (const [index, leg] of legs.entries()) {
    const steps = Math.ceil(leg.meters / 50);
    const dm = leg.meters / steps;
    const dt = (dm * leg.paceS) / 1000;
    for (let i = 0; i < steps; i++) {
      m += dm;
      t += dt * 1000;
      pts.push(mk());
    }
    if (gapAfter && index < legs.length - 1) t += gapAfter * 1000;
  }
  return pts;
}

describe("fastestEffortsFromPath", () => {
  it("finds the fastest window even when it does not start at zero", () => {
    const path = [
      { d: 0, t: 0 },
      { d: 1000, t: 400 },
      { d: 6000, t: 1400 },
    ];
    expect(fastestEffortsFromPath(path, [5000])).toEqual([{ distance_m: 5000, time_s: 1000 }]);
  });

  it("interpolates a standard distance that ends inside a segment", () => {
    const path = [
      { d: 0, t: 0 },
      { d: 4000, t: 1000 },
      { d: 6000, t: 1600 },
    ];
    expect(fastestEffortsFromPath(path, [5000])).toEqual([{ distance_m: 5000, time_s: 1300 }]);
  });

  it("skips distances longer than the path", () => {
    const path = [
      { d: 0, t: 0 },
      { d: 3000, t: 900 },
    ];
    expect(fastestEffortsFromPath(path, [1500, 5000])).toEqual([{ distance_m: 1500, time_s: 450 }]);
  });
});

describe("fastestEffortsFromTrack", () => {
  it("detects a 5k effort inside a longer run using moving time", () => {
    const pts = points(
      [
        { meters: 1000, paceS: 300 },
        { meters: 4200, paceS: 240 },
      ],
      600,
    );
    const fiveK = fastestEffortsFromTrack(pts, [5000]).find((e) => e.distance_m === 5000);
    expect(fiveK).toBeDefined();
    // 200m of the opening leg + the whole 4.2k fast leg; the 600s gap is excluded.
    expect(fiveK!.time_s).toBeGreaterThanOrEqual(1247);
    expect(fiveK!.time_s).toBeLessThanOrEqual(1249);
  });

  it("does not count a distance longer than the track", () => {
    const pts = points([{ meters: 5200, paceS: 260 }]);
    expect(fastestEffortsFromTrack(pts, [10000])).toEqual([]);
  });
});

describe("effortsArePlausible", () => {
  it("rejects impossible standard-distance times and keeps real efforts", () => {
    expect(effortsArePlausible([{ distance_m: 1500, time_s: 175 }])).toBe(false);
    expect(effortsArePlausible([{ distance_m: 3000, time_s: 390 }])).toBe(false);
    expect(
      effortsArePlausible([
        { distance_m: 1500, time_s: 365 },
        { distance_m: 5000, time_s: 1306 },
      ]),
    ).toBe(true);
  });
});

describe("effortsArePlausible", () => {
  it("rejects impossible standard-distance times and keeps real efforts", () => {
    expect(effortsArePlausible([{ distance_m: 1500, time_s: 175 }])).toBe(false);
    expect(effortsArePlausible([{ distance_m: 3000, time_s: 390 }])).toBe(false);
    expect(
      effortsArePlausible([
        { distance_m: 1500, time_s: 365 },
        { distance_m: 5000, time_s: 1306 },
      ]),
    ).toBe(true);
  });
});

describe("fastestEffortsFromStoredRun", () => {
  it("records an exact standard-distance manual run", () => {
    expect(fastestEffortsFromStoredRun(5000, 1327, null)).toEqual([
      { distance_m: 5000, time_s: 1327 },
    ]);
  });

  it("does not prorate a longer manual run without splits", () => {
    expect(fastestEffortsFromStoredRun(5200, 1341, null)).toEqual([]);
  });

  it("uses entered cumulative splits and the final endpoint", () => {
    const splits = [
      { km: 1, time_s: 300 },
      { km: 2, time_s: 600 },
      { km: 3, time_s: 900 },
      { km: 4, time_s: 1200 },
    ];
    expect(fastestEffortsFromStoredRun(5200, 1560, splits, [5000])).toEqual([
      { distance_m: 5000, time_s: 1500 },
    ]);
  });
});
