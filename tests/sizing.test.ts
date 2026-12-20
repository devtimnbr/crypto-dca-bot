import { describe, expect, it } from "vitest";
import { ceilToStep, decimalsOf, OrderSizeError, resolveOrderAmount } from "../src/domain/sizing.js";
import type { MarketInfo } from "../src/domain/types.js";

const market = (overrides: Partial<MarketInfo> = {}): MarketInfo => ({
  symbol: "BTC/EUR",
  base: "BTC",
  quote: "EUR",
  amountStep: 0.00001,
  minAmount: undefined,
  minCost: undefined,
  ...overrides,
});

const noSize = { quoteAmount: undefined, baseAmount: undefined };

describe("decimalsOf", () => {
  it.each([
    [1, 0],
    [0.1, 1],
    [0.001, 3],
    [1e-8, 8],
    [2.5e-7, 8],
    [0.00001, 5],
  ])("decimalsOf(%d) = %d", (step, expected) => {
    expect(decimalsOf(step)).toBe(expected);
  });
});

describe("ceilToStep", () => {
  it("rounds up to the next step", () => {
    expect(ceilToStep(0.000123, 0.0001)).toBe(0.0002);
  });

  it("keeps exact multiples despite floating point noise", () => {
    expect(ceilToStep(0.1 + 0.2, 0.1)).toBe(0.3);
    expect(ceilToStep(0.0003, 0.0001)).toBe(0.0003);
  });

  it("returns the value unchanged without a step", () => {
    expect(ceilToStep(0.123456, undefined)).toBe(0.123456);
  });
});

describe("resolveOrderAmount", () => {
  it("prefers a fixed base amount", () => {
    expect(resolveOrderAmount(market(), 50_000, { baseAmount: 0.001, quoteAmount: 10 })).toBe(0.001);
  });

  it("converts a fixed quote amount at the given price, rounding up", () => {
    // 10 EUR / 30 000 = 0.000333.. -> 0.00034
    expect(resolveOrderAmount(market(), 30_000, { baseAmount: undefined, quoteAmount: 10 })).toBe(0.00034);
  });

  it("never goes below the exchange minimum amount", () => {
    const m = market({ minAmount: 0.0001 });
    expect(resolveOrderAmount(m, 50_000, { baseAmount: undefined, quoteAmount: 1 })).toBe(0.0001);
  });

  it("falls back to the exchange minimum cost", () => {
    expect(resolveOrderAmount(market({ minCost: 5 }), 50_000, noSize)).toBe(0.0001);
  });

  it("falls back to the exchange minimum amount", () => {
    expect(resolveOrderAmount(market({ minAmount: 0.00005 }), 50_000, noSize)).toBe(0.00005);
  });

  it("throws when no size can be determined", () => {
    expect(() => resolveOrderAmount(market(), 50_000, noSize)).toThrow(OrderSizeError);
  });

  it("throws on an invalid price", () => {
    expect(() => resolveOrderAmount(market(), 0, { baseAmount: undefined, quoteAmount: 10 })).toThrow(OrderSizeError);
  });
});
