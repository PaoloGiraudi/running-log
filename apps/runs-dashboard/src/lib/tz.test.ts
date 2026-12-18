// Round-trip tests for the local -> UTC conversion the manual-run form uses:
// a local 'YYYY-MM-DD' + 'HH:MM' must land on the instant the owner sees as
// that wall time, in both CET (winter) and CEST (summer) Berlin.

import { describe, expect, it } from "vite-plus/test";
import { localDate, localTime, localToUtcIso } from "./tz";

const BERLIN = "Europe/Berlin";

describe("localToUtcIso", () => {
  it("converts a winter (CET, UTC+1) wall time", () => {
    const iso = localToUtcIso("2026-11-19", "18:30", BERLIN);
    expect(iso).toBe("2026-11-19T17:30:00.000Z");
  });

  it("converts a summer (CEST, UTC+2) wall time", () => {
    const iso = localToUtcIso("2026-07-19", "07:15", BERLIN);
    expect(iso).toBe("2026-07-19T05:15:00.000Z");
  });

  it("handles midnight crossing back into the previous UTC day", () => {
    const iso = localToUtcIso("2026-11-19", "00:30", BERLIN);
    expect(iso).toBe("2026-11-18T23:30:00.000Z");
  });

  it("round-trips through localDate/localTime", () => {
    for (const [date, time] of [
      ["2026-11-19", "18:30"],
      ["2026-07-19", "06:05"],
      ["2026-03-29", "21:45"],
    ]) {
      const iso = localToUtcIso(date, time, BERLIN);
      expect(iso).not.toBeNull();
      expect(localDate(iso as string, BERLIN)).toBe(date);
      expect(localTime(iso as string, BERLIN)).toBe(time);
    }
  });

  it("rejects malformed input instead of guessing", () => {
    expect(localToUtcIso("19-11-2026", "18:30", BERLIN)).toBeNull();
    expect(localToUtcIso("2026-11-19", "24:30", BERLIN)).toBeNull();
    expect(localToUtcIso("2026-11-19", "18:3", BERLIN)).toBeNull();
    expect(localToUtcIso("2026-02-30", "18:30", BERLIN)).toBeNull(); // out-of-range ISO dates parse as NaN
  });
});
