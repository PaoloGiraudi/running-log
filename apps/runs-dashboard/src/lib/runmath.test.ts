// Unit tests for the GPX-derived interval detection + moving time. The point
// builders walk a straight meridian at leg-controlled speeds, mirroring how
// real sessions look: distance-based reps with standing rests (recording
// gaps) and time-based reps with jog recoveries (continuous logging).

import { describe, expect, it } from "vite-plus/test";
import type { GpxPoint } from "./gpx";
import { computeMovingTime, computeSplits, detectIntervals, runElevation } from "./runmath";

interface Leg {
  durS: number;
  speedMs: number;
  cadenceS?: number;
  /** Standing rest after this leg: the clock jumps, nothing is logged. */
  gapAfterS?: number;
}

const M_PER_DEG = 111_320;

function legPts(legs: Leg[], deviceSpeed = false): GpxPoint[] {
  let t = 1_700_000_000_000;
  let m = 0;
  const mk = (speed: number | null): GpxPoint => ({
    lat: 45 + m / M_PER_DEG,
    lon: 9,
    ele: null,
    tMs: t,
    speedMs: speed,
  });
  const pts: GpxPoint[] = [mk(null)];
  for (const leg of legs) {
    const cadence = leg.cadenceS ?? 1;
    let elapsed = 0;
    while (elapsed < leg.durS) {
      const dt = Math.min(cadence, leg.durS - elapsed);
      m += leg.speedMs * dt;
      t += dt * 1000;
      elapsed += dt;
      pts.push(mk(deviceSpeed ? leg.speedMs : null));
    }
    if (leg.gapAfterS) t += leg.gapAfterS * 1000;
  }
  return pts;
}

/** 6 x ~400m reps at 4.5 m/s with 2 min standing rests between. */
function trackLegs(): Leg[] {
  const legs: Leg[] = [{ durS: 300, speedMs: 2.6, cadenceS: 3 }];
  for (let i = 0; i < 6; i++) {
    legs.push({ durS: 88, speedMs: 4.5, cadenceS: 2, gapAfterS: i < 5 ? 120 : undefined });
  }
  legs.push({ durS: 300, speedMs: 2.4, cadenceS: 3 });
  return legs;
}

/** 5 x 2 min fast with 2 min easy-jog recoveries, no gaps. */
function timeLegs(): Leg[] {
  const legs: Leg[] = [{ durS: 300, speedMs: 2.6, cadenceS: 3 }];
  for (let i = 0; i < 5; i++) {
    legs.push({ durS: 120, speedMs: 4.2, cadenceS: 2 });
    if (i < 4) legs.push({ durS: 120, speedMs: 2.4, cadenceS: 3 });
  }
  legs.push({ durS: 300, speedMs: 2.4, cadenceS: 3 });
  return legs;
}

describe("detectIntervals", () => {
  it("detects distance-based reps with standing rests (gaps)", () => {
    const a = detectIntervals(legPts(trackLegs()));
    expect(a).not.toBeNull();
    expect(a!.intervals).toHaveLength(6);
    expect(a!.recoveries).toHaveLength(5);
    for (const w of a!.intervals) {
      expect(w.dur_s).toBeCloseTo(88, 0);
      expect(w.dist_m).toBeGreaterThan(380); // ~88s * 4.5 m/s = 396m
      expect(w.pace_s_per_km).toBeGreaterThan(200); // ~3:42/km
    }
    for (const r of a!.recoveries) {
      expect(r.dur_s).toBeGreaterThanOrEqual(120);
    }
    expect(a!.warmup!.dur_s).toBeCloseTo(300, 0);
    expect(a!.cooldown!.dur_s).toBeCloseTo(300, 0);
  });

  it("detects time-based reps with jog recoveries (moving recovery)", () => {
    // A slow jog/walk recovery is a valid rest: it sits below the recovery
    // ceiling (2.6 m/s) and well under the rep speed, so the alternating
    // fast/slow pattern reads as intervals rather than pace variation.
    const a = detectIntervals(legPts(timeLegs()));
    expect(a).not.toBeNull();
    expect(a!.intervals).toHaveLength(5);
    expect(a!.recoveries).toHaveLength(4);
    for (const w of a!.intervals) {
      expect(w.dur_s).toBeCloseTo(120, 0);
    }
    for (const r of a!.recoveries) {
      expect(r.dur_s).toBeCloseTo(120, 0);
    }
  });

  it("works the same with device-reported speeds", () => {
    const a = detectIntervals(legPts(trackLegs(), true));
    expect(a).not.toBeNull();
    expect(a!.intervals).toHaveLength(6);
  });

  it("returns null for a steady easy run", () => {
    expect(detectIntervals(legPts([{ durS: 1500, speedMs: 2.6, cadenceS: 3 }]))).toBeNull();
  });

  it("returns null for a steady easy run at coarse ~10s cadence", () => {
    // Regression: a fixed 10s gap threshold misread this cadence as one long
    // recording gap and fabricated work phases out of nothing.
    expect(detectIntervals(legPts([{ durS: 1500, speedMs: 2.9, cadenceS: 10 }]))).toBeNull();
  });

  it("still detects reps at coarse ~10s cadence", () => {
    const legs: Leg[] = [{ durS: 300, speedMs: 2.6, cadenceS: 10 }];
    for (let i = 0; i < 4; i++) {
      legs.push({ durS: 120, speedMs: 4.2, cadenceS: 10, gapAfterS: 120 });
    }
    legs.push({ durS: 300, speedMs: 2.4, cadenceS: 10 });
    const a = detectIntervals(legPts(legs));
    expect(a).not.toBeNull();
    expect(a!.intervals).toHaveLength(4);
    expect(a!.recoveries).toHaveLength(3);
  });

  it("returns null for a steady race-pace run (one long work phase)", () => {
    expect(detectIntervals(legPts([{ durS: 1500, speedMs: 4.3, cadenceS: 2 }]))).toBeNull();
  });

  it("returns null when only two reps were run", () => {
    const legs: Leg[] = [{ durS: 300, speedMs: 2.6, cadenceS: 3 }];
    for (let i = 0; i < 2; i++) {
      legs.push({ durS: 120, speedMs: 4.2, cadenceS: 2, gapAfterS: 120 });
    }
    legs.push({ durS: 300, speedMs: 2.4, cadenceS: 3 });
    expect(detectIntervals(legPts(legs))).toBeNull();
  });

  it("dissolves GPS jitter blips instead of counting them as reps", () => {
    const legs: Leg[] = [
      { durS: 600, speedMs: 2.6, cadenceS: 3 },
      { durS: 2, speedMs: 6 }, // jitter spike
      { durS: 600, speedMs: 2.6, cadenceS: 3 },
      { durS: 2, speedMs: 6 }, // another
      { durS: 600, speedMs: 2.6, cadenceS: 3 },
    ];
    expect(detectIntervals(legPts(legs))).toBeNull();
  });

  it("absorbs a brief mid-rep dip into the rep instead of splitting it", () => {
    const legs: Leg[] = [{ durS: 300, speedMs: 2.6, cadenceS: 3 }];
    for (let i = 0; i < 3; i++) {
      legs.push({ durS: 58, speedMs: 4.2, cadenceS: 2 });
      legs.push({ durS: 4, speedMs: 1.2, cadenceS: 1 }); // mid-rep dip
      legs.push({ durS: 58, speedMs: 4.2, cadenceS: 2, gapAfterS: 120 });
    }
    legs.push({ durS: 300, speedMs: 2.4, cadenceS: 3 });
    const a = detectIntervals(legPts(legs));
    expect(a).not.toBeNull();
    expect(a!.intervals).toHaveLength(3);
    for (const w of a!.intervals) {
      expect(w.dur_s).toBeCloseTo(120, 0); // 58 + 4 + 58, not split
    }
  });

  it("detects hill sprints with walk-down recoveries (no stops)", () => {
    const legs: Leg[] = [{ durS: 300, speedMs: 2.6, cadenceS: 3 }];
    for (let i = 0; i < 8; i++) {
      legs.push({ durS: 40, speedMs: 4.3, cadenceS: 2 });
      if (i < 7) legs.push({ durS: 120, speedMs: 1.5, cadenceS: 3 });
    }
    legs.push({ durS: 240, speedMs: 2.4, cadenceS: 3 });
    const a = detectIntervals(legPts(legs));
    expect(a).not.toBeNull();
    expect(a!.intervals).toHaveLength(8);
    expect(a!.recoveries).toHaveLength(7);
    for (const w of a!.intervals) {
      expect(w.dur_s).toBeCloseTo(40, 0);
    }
    for (const r of a!.recoveries) {
      expect(r.dur_s).toBeCloseTo(120, 0);
      expect(r.dist_m).toBeGreaterThan(150); // the walk-down covers real ground
    }
    expect(a!.warmup!.dur_s).toBeCloseTo(300, 0);
    expect(a!.cooldown!.dur_s).toBeCloseTo(240, 0);
  });

  it("returns null for a surge-style easy run (recovery too fast)", () => {
    // Recoveries at 3.1 m/s sit above the recovery ceiling (2.6 m/s), so
    // this is just a steady run's pace variation, not an interval session.
    const legs: Leg[] = [{ durS: 300, speedMs: 3.0, cadenceS: 3 }];
    for (let i = 0; i < 5; i++) {
      legs.push({ durS: 40, speedMs: 3.6, cadenceS: 2 });
      legs.push({ durS: 150, speedMs: 3.1, cadenceS: 3 });
    }
    legs.push({ durS: 300, speedMs: 3.0, cadenceS: 3 });
    expect(detectIntervals(legPts(legs))).toBeNull();
  });

  it("returns null for a hilly easy run (fast descents, no real reps)", () => {
    const legs: Leg[] = [
      { durS: 600, speedMs: 2.2, cadenceS: 3 },
      { durS: 60, speedMs: 3.2, cadenceS: 2 },
      { durS: 600, speedMs: 2.2, cadenceS: 3 },
      { durS: 60, speedMs: 3.2, cadenceS: 2 },
      { durS: 600, speedMs: 2.2, cadenceS: 3 },
    ];
    expect(detectIntervals(legPts(legs))).toBeNull();
  });

  it("ignores runs with too few points", () => {
    expect(detectIntervals(legPts([{ durS: 60, speedMs: 4.2 }]).slice(0, 3))).toBeNull();
  });
});

describe("computeMovingTime", () => {
  it("excludes standing rests (gaps) from the moving time", () => {
    // 300 warmup + 6*88 reps + 300 cooldown = 1128s of running,
    // 5 * 120s of rests excluded.
    expect(computeMovingTime(legPts(trackLegs()))).toBeCloseTo(1128, 0);
  });

  it("counts everything on a continuous session (no gaps)", () => {
    // 300 + 5*120 + 4*120 + 300 = 1680s.
    expect(computeMovingTime(legPts(timeLegs()))).toBeCloseTo(1680, 0);
  });

  it("excludes stationary points but keeps the surrounding movement", () => {
    const legs: Leg[] = [
      { durS: 60, speedMs: 2.6, cadenceS: 3 },
      { durS: 30, speedMs: 0.2, cadenceS: 3 }, // standing at a crossing
      { durS: 60, speedMs: 2.6, cadenceS: 3 },
    ];
    expect(computeMovingTime(legPts(legs))).toBeCloseTo(120, 0);
  });
});

/** A straight 10m/10s point series with a chosen elevation ramp. */
function elevationPts(deltaPerPoint: number, points = 200, stepM = 10, stepS = 10): GpxPoint[] {
  let m = 0;
  let t = 1_700_000_000_000;
  const out: GpxPoint[] = [];
  for (let i = 0; i < points; i++) {
    out.push({
      lat: 45 + m / M_PER_DEG,
      lon: 9,
      ele: i * deltaPerPoint,
      tMs: t,
      speedMs: null,
    });
    m += stepM;
    t += stepS * 1000;
  }
  return out;
}

describe("runElevation", () => {
  it("returns null when the track carries no elevation", () => {
    expect(runElevation(legPts([{ durS: 60, speedMs: 4.2 }]))).toBeNull();
  });

  it("sums a steady climb, ignoring sub-threshold altimeter noise", () => {
    const ele = runElevation(elevationPts(0.5));
    expect(ele).not.toBeNull();
    expect(ele!.gain_m).toBeGreaterThan(95);
    expect(ele!.gain_m).toBeLessThanOrEqual(100);
    expect(ele!.loss_m).toBe(0);
  });

  it("sums a descent as loss", () => {
    const ele = runElevation(elevationPts(-0.5));
    expect(ele!.gain_m).toBe(0);
    expect(ele!.loss_m).toBeGreaterThan(95);
    expect(ele!.loss_m).toBeLessThanOrEqual(100);
  });
});

describe("computeSplits", () => {
  it("splits a steady run at every kilometer with cumulative moving time", () => {
    // 5 m/s for 500s = 2.5km, so 2 full splits and a ~500m partial. The
    // Vincenty conversion is not exact to the centimeter, hence the ranges.
    const splits = computeSplits(legPts([{ durS: 500, speedMs: 5, cadenceS: 1 }]));

    expect(splits).toHaveLength(3);
    expect(splits[0].dist_m).toBeCloseTo(1000, 0);
    expect(splits[1].dist_m).toBeCloseTo(1000, 0);
    expect(splits[2].dist_m).toBeGreaterThan(490);
    expect(splits[2].dist_m).toBeLessThan(510);
    expect(Math.round(splits[0].time_s)).toBe(200);
    expect(Math.round(splits[1].time_s)).toBe(200);
    expect(splits[2].time_s).toBeGreaterThan(98);
    expect(splits[2].time_s).toBeLessThan(102);
    expect(splits[2].cum_s).toBeGreaterThan(498);
    expect(splits[2].cum_s).toBeLessThan(502);
    expect(splits[0].pace_s_per_km).toBeCloseTo(200, 0);
    expect(splits[2].pace_s_per_km).toBeCloseTo(200, 0);
  });

  it("uses moving time, so recording gaps do not inflate a split", () => {
    // 1km at 4 m/s (250s), a 120s rest, then 1km at 4 m/s (250s).
    const splits = computeSplits(
      legPts([
        { durS: 250, speedMs: 4, cadenceS: 2 },
        { durS: 250, speedMs: 4, cadenceS: 2, gapAfterS: 120 },
      ]),
    );
    expect(splits.map((s) => Math.round(s.time_s))).toEqual([250, 250]);
    expect(splits[1].cum_s).toBeCloseTo(500, 0);
  });

  it("adds each split's share of the ascent and descent", () => {
    // 1990m with a steady 0.5m-per-point climb: ~99m total, split at 1km.
    const splits = computeSplits(elevationPts(0.5));
    const gain = splits.reduce((sum, s) => sum + s.ele_gain_m, 0);
    expect(gain).toBeGreaterThan(95);
    expect(gain).toBeLessThanOrEqual(100);
    expect(splits.every((s) => s.ele_gain_m >= 0 && s.ele_loss_m === 0)).toBe(true);
  });
});
