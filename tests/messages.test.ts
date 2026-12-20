import { describe, expect, it } from "vitest";
import type { MarketInfo, OrderRecord } from "../src/domain/types.js";
import { orderMessage, recentOrdersMessage, statsMessage } from "../src/notifications/messages.js";

const market: MarketInfo = {
  symbol: "BTC/EUR",
  base: "BTC",
  quote: "EUR",
  amountStep: undefined,
  minAmount: undefined,
  minCost: undefined,
};
const ctx = { market, display: { baseDecimals: 8, quoteDecimals: 2 } };

const order: OrderRecord = {
  id: 1,
  timestamp: Date.UTC(2026, 0, 1),
  symbol: "BTC/EUR",
  base: "BTC",
  quote: "EUR",
  orderType: "market",
  amount: 0.0002,
  price: 50_000,
  cost: 10,
  baseTotal: 0.01,
  quoteTotal: 100,
  nextOrderInMs: 86_400_000,
  exchangeOrderId: "x",
  status: "filled",
};

describe("messages", () => {
  it("renders an order with balance and budget projection", () => {
    const message = orderMessage(ctx, order, { base: 0.01, quote: 100 });
    expect(message).toContain("0.0002 BTC");
    expect(message).toContain("10 EUR");
    expect(message).toContain("(10 orders)");
  });

  it("flags estimated fills and open limit orders", () => {
    expect(orderMessage(ctx, { ...order, status: "unknown" }, undefined)).toContain("estimated");
    expect(orderMessage(ctx, { ...order, status: "open" }, undefined)).toContain("Limit Order Placed");
  });

  it("escapes dynamic content", () => {
    const evil = { ...ctx, market: { ...market, base: "<script>" } };
    expect(recentOrdersMessage(evil, [order])).toContain("&lt;script&gt;");
  });

  it("shows performance when a price is available", () => {
    const summary = {
      totalOrders: 1,
      totalAmount: 0.0002,
      totalCost: 10,
      averagePrice: 50_000,
      firstOrderAt: 0,
      lastOrderAt: 0,
    };
    const ticker = {
      bid: undefined,
      ask: undefined,
      last: 60_000,
      change: 100,
      percentage: 1.5,
      high: 61_000,
      low: 59_000,
      baseVolume: undefined,
    };
    const message = statsMessage(ctx, summary, ticker);
    expect(message).toContain("+2 EUR (+20%)");
    expect(message).toContain("+1.5%");
  });

  it("handles the empty state", () => {
    expect(statsMessage(ctx, undefined, undefined)).toContain("No orders yet");
    expect(recentOrdersMessage(ctx, [])).toContain("No orders yet");
  });
});
