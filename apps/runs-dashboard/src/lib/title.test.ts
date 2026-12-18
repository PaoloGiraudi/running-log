// Default manual-run title: the weekday from the entry's local calendar date
// plus the distance, matching the ingest Worker's dominant template. Always
// deterministic here - the form previews it while the user types - and never
// carries a trailing ".0" (8043 m is "8k", not "8.0k").

import { describe, expect, it } from "vite-plus/test";
import { autoRunTitle, weekdayName } from "./title";

describe("weekdayName", () => {
  it("reads the calendar date, not the UTC clock", () => {
    expect(weekdayName("2026-11-15")).toBe("Sunday");
    expect(weekdayName("2026-11-16")).toBe("Monday");
  });

  it("returns empty for anything that is not a date", () => {
    expect(weekdayName("")).toBe("");
    expect(weekdayName("not-a-date")).toBe("");
  });
});

describe("autoRunTitle", () => {
  it("uses the weekday and the distance in km", () => {
    expect(autoRunTitle("2026-11-15", 7.164)).toBe("Sunday 7.2k");
  });

  it("drops a trailing .0", () => {
    expect(autoRunTitle("2026-11-15", 5)).toBe("Sunday 5k");
    expect(autoRunTitle("2026-11-15", 8.043)).toBe("Sunday 8k");
    expect(autoRunTitle("2026-11-15", 21.097)).toBe("Sunday 21.1k");
  });

  it("falls back to a plain weekday run until a distance is typed", () => {
    expect(autoRunTitle("2026-11-15", null)).toBe("Sunday run");
    expect(autoRunTitle("2026-11-15", 0)).toBe("Sunday run");
    expect(autoRunTitle("2026-11-15", Number.NaN)).toBe("Sunday run");
  });

  it("returns empty when the date is unusable", () => {
    expect(autoRunTitle("", 5)).toBe("");
  });
});
