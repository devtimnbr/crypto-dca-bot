import type { OrderRecord } from "./types.js";

export interface OrderSummary {
  readonly totalOrders: number;
  readonly totalAmount: number;
  readonly totalCost: number;
  /** Volume weighted average purchase price (total cost / total amount). */
  readonly averagePrice: number;
  readonly firstOrderAt: number;
  readonly lastOrderAt: number;
}

export interface PeriodStats {
  /** Bucket key, e.g. `2026-12-19` (day) or `2026-12` (month), in local time. */
  readonly period: string;
  readonly orders: number;
  readonly amount: number;
  readonly cost: number;
}

export interface Performance {
  readonly currentValue: number;
  readonly profit: number;
  readonly profitPercent: number;
  readonly priceVsAveragePercent: number;
}

type Order = Pick<OrderRecord, "timestamp" | "amount" | "cost">;

/** Performance of everything the bot bought, valued at `currentPrice`. */
export function computePerformance(summary: OrderSummary, currentPrice: number): Performance {
  const currentValue = summary.totalAmount * currentPrice;
  const profit = currentValue - summary.totalCost;
  return {
    currentValue,
    profit,
    profitPercent: summary.totalCost > 0 ? (profit / summary.totalCost) * 100 : 0,
    priceVsAveragePercent: summary.averagePrice > 0 ? (currentPrice / summary.averagePrice - 1) * 100 : 0,
  };
}

const pad = (n: number): string => String(n).padStart(2, "0");
export const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const monthKey = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;

/**
 * Groups orders into the last `count` days or months (local time), newest first.
 * Periods without orders are included with zero values.
 */
export function groupByPeriod(
  orders: readonly Order[],
  unit: "day" | "month",
  count: number,
  now: Date = new Date(),
): PeriodStats[] {
  const keyOf = unit === "day" ? dayKey : monthKey;
  const buckets = new Map<string, { orders: number; amount: number; cost: number }>();

  for (let i = 0; i < count; i++) {
    const date =
      unit === "day"
        ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
        : new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.set(keyOf(date), { orders: 0, amount: 0, cost: 0 });
  }

  for (const order of orders) {
    const bucket = buckets.get(keyOf(new Date(order.timestamp)));
    if (!bucket) continue;
    bucket.orders += 1;
    bucket.amount += order.amount;
    bucket.cost += order.cost;
  }

  return [...buckets].map(([period, stats]) => ({ period, ...stats }));
}

/** Start (inclusive, local midnight) of the oldest period covered by `groupByPeriod`. */
export function periodStart(unit: "day" | "month", count: number, now: Date = new Date()): Date {
  return unit === "day"
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1))
    : new Date(now.getFullYear(), now.getMonth() - (count - 1), 1);
}
