import { describe, expect, it } from "vitest";
import { computePerformance, groupByPeriod, periodStart } from "../src/domain/statistics.js";

describe("computePerformance", () => {
  it("values acquired coins at the current price", () => {
    const summary = {
      totalOrders: 2,
      totalAmount: 0.002,
      totalCost: 100,
      averagePrice: 50_000,
      firstOrderAt: 0,
      lastOrderAt: 0,
    };
    const perf = computePerformance(summary, 60_000);
    expect(perf.currentValue).toBeCloseTo(120);
    expect(perf.profit).toBeCloseTo(20);
    expect(perf.profitPercent).toBeCloseTo(20);
    expect(perf.priceVsAveragePercent).toBeCloseTo(20);
  });
});

describe("groupByPeriod", () => {
  const now = new Date(2026, 11, 19, 15, 0);
  const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime();

  it("buckets orders by local day, newest first, including empty days", () => {
    const orders = [
      { timestamp: at(2026, 11, 19), amount: 1, cost: 10 },
      { timestamp: at(2026, 11, 19, 8), amount: 2, cost: 20 },
      { timestamp: at(2026, 11, 17), amount: 3, cost: 30 },
      { timestamp: at(2026, 11, 1), amount: 9, cost: 90 }, // outside window
    ];
    expect(groupByPeriod(orders, "day", 3, now)).toEqual([
      { period: "2026-12-19", orders: 2, amount: 3, cost: 30 },
      { period: "2026-12-18", orders: 0, amount: 0, cost: 0 },
      { period: "2026-12-17", orders: 1, amount: 3, cost: 30 },
    ]);
  });

  it("buckets orders by month across a year boundary", () => {
    const orders = [{ timestamp: at(2025, 11, 31), amount: 1, cost: 10 }];
    const result = groupByPeriod(orders, "month", 13, now);
    expect(result).toHaveLength(13);
    expect(result[0]?.period).toBe("2026-12");
    expect(result[12]).toEqual({ period: "2025-12", orders: 1, amount: 1, cost: 10 });
  });

  it("periodStart matches the oldest bucket", () => {
    expect(periodStart("day", 7, now)).toEqual(new Date(2026, 11, 13));
    expect(periodStart("month", 6, now)).toEqual(new Date(2026, 6, 1));
  });
});
