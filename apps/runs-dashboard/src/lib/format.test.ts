// Round-trip tests for the PB time entry parser. The forms accept what
// fmtPbTime prints ('M:SS' under an hour, 'H:MM:SS' above) plus fractions.
// parseKmInput mirrors that for the distance field, where a numeric keypad
// may emit the locale's decimal comma.

import { describe, expect, it } from "vite-plus/test";
import { fmtKm, fmtPbTime, parseKmInput, parseTimeInput } from "./format";

describe("parseTimeInput", () => {
  it("parses M:SS", () => {
    expect(parseTimeInput("16:57")).toBe(1017);
    expect(parseTimeInput("0:57")).toBe(57);
  });

  it("parses H:MM:SS", () => {
    expect(parseTimeInput("1:02:03")).toBe(3723);
    expect(parseTimeInput("3:00:00")).toBe(10800);
  });

  it("treats a bare number as seconds", () => {
    expect(parseTimeInput("57")).toBe(57);
    expect(parseTimeInput("252")).toBe(252);
  });

  it("accepts fractional seconds", () => {
    expect(parseTimeInput("9:58.5")).toBe(598.5);
    expect(parseTimeInput("1:02:03.25")).toBe(3723.25);
  });

  it("trims surrounding whitespace", () => {
    expect(parseTimeInput("  16:57  ")).toBe(1017);
  });

  it("rejects minutes or seconds out of range", () => {
    expect(parseTimeInput("16:75")).toBeNull();
    expect(parseTimeInput("1:75:03")).toBeNull();
    expect(parseTimeInput("1:02:60")).toBeNull();
  });

  it("rejects shapes it cannot understand", () => {
    expect(parseTimeInput("")).toBeNull();
    expect(parseTimeInput("abc")).toBeNull();
    expect(parseTimeInput("-5:00")).toBeNull();
    expect(parseTimeInput("1:2:3:4")).toBeNull();
    expect(parseTimeInput("16:")).toBeNull();
  });

  it("round-trips through fmtPbTime", () => {
    for (const s of [1017, 3723, 57, 10800]) {
      expect(parseTimeInput(fmtPbTime(s))).toBe(s);
    }
  });
});

describe("fmtKm", () => {
  it("formats stored meter distances with two decimal places", () => {
    expect(fmtKm(5125)).toBe("5.13");
    expect(fmtKm(5000)).toBe("5.00");
  });
});

describe("parseKmInput", () => {
  it("accepts a dot or the locale's comma", () => {
    expect(parseKmInput("7.2")).toBe(7.2);
    expect(parseKmInput("7,2")).toBe(7.2);
    expect(parseKmInput(" 21 ")).toBe(21);
  });

  it("returns null for empty or non-numeric text", () => {
    expect(parseKmInput("")).toBeNull();
    expect(parseKmInput("   ")).toBeNull();
    expect(parseKmInput("7.2k")).toBeNull();
  });
});
