import { describe, expect, it } from "vitest";
import { escapeHtml, formatNumber, formatPercent, formatSigned } from "../src/utils/format.js";

describe("formatNumber", () => {
  it.each([
    [1234567.891, 2, "1,234,567.89"],
    [0.1234567, 3, "0.123"],
    [5.6789, 0, "6"],
    [1.5, 8, "1.5"],
    [123, 2, "123"],
    [1e-8, 8, "0.00000001"],
    [0.00001234, 2, "0.0000123"],
    [-1234.5, 2, "-1,234.5"],
    [Number.NaN, 2, "0"],
    [Number.POSITIVE_INFINITY, 2, "0"],
  ])("formatNumber(%d, %d) = %s", (value, decimals, expected) => {
    expect(formatNumber(value, decimals)).toBe(expected);
  });
});

describe("formatPercent / formatSigned", () => {
  it("adds a plus sign to positive values", () => {
    expect(formatPercent(4.214)).toBe("+4.21%");
    expect(formatPercent(-3)).toBe("-3%");
    expect(formatSigned(12.5)).toBe("+12.5");
    expect(formatSigned(0)).toBe("0");
  });
});

describe("escapeHtml", () => {
  it("escapes Telegram HTML control characters", () => {
    expect(escapeHtml("<b>A & B</b>")).toBe("&lt;b&gt;A &amp; B&lt;/b&gt;");
  });
});
