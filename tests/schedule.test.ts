import { describe, expect, it } from "vitest";
import { msUntilNextOrder, nextOrderDelayMs, projectBudgetDepletion } from "../src/domain/schedule.js";

const DAY = 86_400_000;

describe("nextOrderDelayMs", () => {
  it("spreads the budget evenly over the duration", () => {
    // 10 of 300 EUR over 30 days -> one order per day
    expect(nextOrderDelayMs(10, 300, 30 * DAY)).toBe(DAY);
  });

  it("waits proportionally longer for bigger orders", () => {
    expect(nextOrderDelayMs(20, 300, 30 * DAY)).toBe(2 * DAY);
  });

  it("falls back to the full duration for a non-positive cost", () => {
    expect(nextOrderDelayMs(0, 300, 30 * DAY)).toBe(30 * DAY);
  });
});

describe("msUntilNextOrder", () => {
  it("is due immediately without previous orders", () => {
    expect(msUntilNextOrder(undefined, 1_000)).toBe(0);
  });

  it("returns the remaining wait time", () => {
    expect(msUntilNextOrder({ timestamp: 1_000, nextOrderInMs: 5_000 }, 2_000)).toBe(4_000);
  });

  it("never returns a negative wait", () => {
    expect(msUntilNextOrder({ timestamp: 1_000, nextOrderInMs: 5_000 }, 10_000)).toBe(0);
  });
});

describe("projectBudgetDepletion", () => {
  it("counts how many more orders the balance covers", () => {
    expect(projectBudgetDepletion(105, 10, DAY)).toEqual({ remainingOrders: 10, remainingMs: 10 * DAY });
  });

  it("returns undefined for unusable input", () => {
    expect(projectBudgetDepletion(100, 0, DAY)).toBeUndefined();
  });
});
