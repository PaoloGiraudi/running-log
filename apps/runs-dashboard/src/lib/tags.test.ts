// Unit tests for tag normalization. Tags are the replacement for the old
// per-feature boolean columns, so the same tag typed in different ways must
// collapse to one row (the tags table is UNIQUE COLLATE NOCASE).

import { describe, expect, it } from "vite-plus/test";
import {
  MAX_TAGS_PER_RUN,
  MAX_TAG_LENGTH,
  normalizeTag,
  normalizeTags,
  parseTagInput,
} from "./tags";

describe("normalizeTag", () => {
  it("trims, lowercases and collapses whitespace", () => {
    expect(normalizeTag("  Morning   Run ")).toBe("morning run");
    expect(normalizeTag("RACE")).toBe("race");
  });

  it("rejects empty, overlong and punctuated names", () => {
    expect(normalizeTag("   ")).toBeNull();
    expect(normalizeTag("x".repeat(MAX_TAG_LENGTH + 1))).toBeNull();
    expect(normalizeTag("race!")).toBeNull();
    expect(normalizeTag("a/b")).toBeNull();
  });

  it("allows letters, digits, spaces, dashes and underscores", () => {
    expect(normalizeTag("track-1000")).toBe("track-1000");
    expect(normalizeTag("easy_12 km")).toBe("easy_12 km");
    expect(normalizeTag("città")).toBe("città");
  });
});

describe("parseTagInput", () => {
  it("splits on commas and drops invalid entries", () => {
    expect(parseTagInput("race, , Treadmill!, morning run")).toEqual(["race", "morning run"]);
  });

  it("collapses duplicates", () => {
    expect(parseTagInput("race, Race, RACE")).toEqual(["race"]);
  });

  it("caps the number of tags", () => {
    const raw = Array.from({ length: MAX_TAGS_PER_RUN + 4 }, (_, i) => `tag${i}`).join(",");
    expect(parseTagInput(raw)).toHaveLength(MAX_TAGS_PER_RUN);
  });

  it("returns an empty list for an empty field", () => {
    expect(parseTagInput("")).toEqual([]);
    expect(parseTagInput("   ")).toEqual([]);
  });
});

describe("normalizeTags", () => {
  it("normalizes a mixed checkbox + free-text set", () => {
    expect(normalizeTags(["race", "Treadmill", "race"])).toEqual(["race", "treadmill"]);
  });
});
