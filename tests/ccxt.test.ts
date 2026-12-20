import ccxt from "ccxt";
import { describe, expect, it } from "vitest";
import { classifyCcxtError, toPlacedOrder } from "../src/exchange/CcxtExchangeClient.js";
import type { BuyOrderRequest, ExchangeErrorKind } from "../src/exchange/ExchangeClient.js";

const market: BuyOrderRequest = { symbol: "BTC/EUR", type: "market", amount: 0.001, price: 50_000 };

describe("toPlacedOrder", () => {
  it("uses the reported fill of a market order", () => {
    expect(toPlacedOrder({ id: "1", filled: 0.00099, average: 50_100, cost: 49.6 }, market)).toEqual({
      exchangeOrderId: "1",
      amount: 0.00099,
      price: 50_100,
      cost: 49.6,
      status: "filled",
    });
  });

  it("derives the cost when the exchange omits it", () => {
    expect(toPlacedOrder({ id: "1", filled: 0.001, price: 50_000 }, market).cost).toBeCloseTo(50);
  });

  it("falls back to the estimate when no fill is reported", () => {
    expect(toPlacedOrder({ id: "1" }, market)).toEqual({
      exchangeOrderId: "1",
      amount: 0.001,
      price: 50_000,
      cost: 50,
      status: "unknown",
    });
  });

  it("distrusts implausibly large fills", () => {
    expect(toPlacedOrder({ id: "1", filled: 50, average: 50_000 }, market).status).toBe("unknown");
  });

  it("marks limit orders as open until the exchange reports them closed", () => {
    const limit = { ...market, type: "limit" as const };
    expect(toPlacedOrder({ id: "2", status: "open" }, limit).status).toBe("open");
    expect(toPlacedOrder({ id: "2", status: "closed" }, limit).status).toBe("filled");
  });
});

describe("classifyCcxtError", () => {
  it.each<[Error, ExchangeErrorKind]>([
    [new ccxt.InsufficientFunds("x"), "insufficient-funds"],
    [new ccxt.AuthenticationError("x"), "auth"],
    [new ccxt.InvalidOrder("x"), "invalid-order"],
    [new ccxt.RequestTimeout("x"), "network"],
    [new ccxt.RateLimitExceeded("x"), "network"],
    [new ccxt.ExchangeNotAvailable("x"), "network"],
    [new Error("x"), "other"],
  ])("classifies %s", (error, kind) => {
    expect(classifyCcxtError(error)).toBe(kind);
  });
});
