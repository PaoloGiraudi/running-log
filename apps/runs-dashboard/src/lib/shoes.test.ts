import { describe, expect, it } from "vite-plus/test";
import { DEFAULT_SHOE_TARGET_KM, parseShoeTargetKm, resolveShoeTargetKm } from "./shoes.js";

describe("parseShoeTargetKm", () => {
  it("treats blank as inherit (null)", () => {
    expect(parseShoeTargetKm("")).toBeNull();
    expect(parseShoeTargetKm("   ")).toBeNull();
  });

  it("accepts whole kilometers in range", () => {
    expect(parseShoeTargetKm("450")).toBe(450);
    expect(parseShoeTargetKm(" 700 ")).toBe(700);
  });

  it("rejects decimals, out-of-range and non-numbers", () => {
    expect(parseShoeTargetKm("450.5")).toBeUndefined();
    expect(parseShoeTargetKm("49")).toBeUndefined();
    expect(parseShoeTargetKm("5001")).toBeUndefined();
    expect(parseShoeTargetKm("abc")).toBeUndefined();
  });
});

describe("resolveShoeTargetKm", () => {
  it("falls back to 700 for missing or invalid values", () => {
    expect(resolveShoeTargetKm(undefined)).toBe(DEFAULT_SHOE_TARGET_KM);
    expect(resolveShoeTargetKm("")).toBe(DEFAULT_SHOE_TARGET_KM);
    expect(resolveShoeTargetKm("nope")).toBe(DEFAULT_SHOE_TARGET_KM);
    expect(resolveShoeTargetKm(600)).toBe(600);
  });
});
