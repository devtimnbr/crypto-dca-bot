import { describe, expect, it } from "vitest";
import { formatDuration, parseDuration } from "../src/utils/duration.js";

describe("parseDuration", () => {
  it.each([
    ["30d", 30 * 86_400_000],
    ["1w", 604_800_000],
    ["12h", 43_200_000],
    ["1d 12h", 129_600_000],
    ["1.5h", 5_400_000],
    ["90m", 5_400_000],
    ["500ms", 500],
    ["2W", 2 * 604_800_000],
  ])("parses %s", (input, expected) => {
    expect(parseDuration(input)).toBe(expected);
  });

  it.each(["", "abc", "30", "d30", "30 days", "0d", "-1d", "1d x"])("rejects %j", (input) => {
    expect(parseDuration(input)).toBeUndefined();
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "0m"],
    [-5, "0m"],
    [59_000, "0m"],
    [60_000, "1m"],
    [3_660_000, "1h 1m"],
    [86_400_000, "1d"],
    [90_061_000, "1d 1h 1m"],
  ])("formats %d ms as %s", (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });
});
