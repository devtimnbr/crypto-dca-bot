import { describe, expect, it } from "vitest";
import { DcaBot, RETRY_DELAY_MS, referencePrice } from "../src/bot/DcaBot.js";
import type { DcaConfig } from "../src/config.js";
import type { Balance, MarketInfo, PlacedOrder, Ticker } from "../src/domain/types.js";
import { ExchangeError, type BuyOrderRequest, type ExchangeClient } from "../src/exchange/ExchangeClient.js";
import { silentLogger } from "../src/logger.js";
import type { Notifier } from "../src/notifications/Notifier.js";
import { openDatabase } from "../src/persistence/database.js";
import { OrderRepository } from "../src/persistence/OrderRepository.js";

const DAY = 86_400_000;

const MARKET: MarketInfo = {
  symbol: "BTC/EUR",
  base: "BTC",
  quote: "EUR",
  amountStep: 0.00001,
  minAmount: 0.00001,
  minCost: 5,
};

const TICKER: Ticker = {
  bid: 49_990,
  ask: 50_000,
  last: 50_000,
  change: undefined,
  percentage: undefined,
  high: undefined,
  low: undefined,
  baseVolume: undefined,
};

const DCA: DcaConfig = {
  pair: "BTC/EUR",
  budget: 300,
  durationMs: 30 * DAY,
  orderType: "market",
  orderSize: { quoteAmount: 10, baseAmount: undefined },
};

class FakeExchange implements ExchangeClient {
  readonly id = "fake";
  readonly orders: BuyOrderRequest[] = [];
  failures: ExchangeError[] = [];
  loadFailures: ExchangeError[] = [];

  loadMarket(): Promise<MarketInfo> {
    const failure = this.loadFailures.shift();
    return failure ? Promise.reject(failure) : Promise.resolve(MARKET);
  }

  fetchTicker(): Promise<Ticker> {
    return Promise.resolve(TICKER);
  }

  fetchBalance(): Promise<Balance> {
    return Promise.resolve({ base: 0.01, quote: 100 });
  }

  roundAmount(_symbol: string, amount: number): number {
    return Number(amount.toFixed(5));
  }

  createBuyOrder(request: BuyOrderRequest): Promise<PlacedOrder> {
    const failure = this.failures.shift();
    if (failure) return Promise.reject(failure);
    this.orders.push(request);
    return Promise.resolve({
      exchangeOrderId: `o${this.orders.length}`,
      amount: request.amount,
      price: request.price,
      cost: request.amount * request.price,
      status: "filled",
    });
  }
}

class RecordingNotifier implements Notifier {
  readonly messages: string[] = [];
  start(): Promise<void> {
    return Promise.resolve();
  }
  notify(html: string): Promise<void> {
    this.messages.push(html);
    return Promise.resolve();
  }
  stop(): void {
    // noop
  }
}

/** Virtual clock: every sleep advances time; the run stops after `maxSleeps`. */
function harness(options: { maxSleeps: number; startAt?: number; repo?: OrderRepository; dca?: DcaConfig }) {
  let now = options.startAt ?? Date.UTC(2026, 0, 1);
  const sleeps: number[] = [];
  const controller = new AbortController();
  const exchange = new FakeExchange();
  const notifier = new RecordingNotifier();
  const orders = options.repo ?? new OrderRepository(openDatabase(":memory:"));

  const bot = new DcaBot({
    dca: options.dca ?? DCA,
    display: { baseDecimals: 8, quoteDecimals: 2 },
    exchange,
    orders,
    notifier,
    logger: silentLogger,
    now: () => now,
    sleep: (ms) => {
      sleeps.push(ms);
      now += ms;
      if (sleeps.length >= options.maxSleeps) controller.abort();
      return Promise.resolve();
    },
  });

  return { bot, exchange, notifier, orders, sleeps, run: () => bot.run(controller.signal) };
}

describe("DcaBot", () => {
  it("buys immediately on first start and paces orders to spend the budget evenly", async () => {
    const h = harness({ maxSleeps: 3 });
    await h.run();

    // 10 EUR / 50 000 = 0.0002 BTC per order; 10 of 300 EUR over 30 days -> one order per day
    expect(h.exchange.orders).toHaveLength(3);
    expect(h.exchange.orders[0]).toEqual({ symbol: "BTC/EUR", type: "market", amount: 0.0002, price: 50_000 });
    expect(h.sleeps).toEqual([DAY, DAY, DAY]);
    expect(h.orders.summary("BTC/EUR")).toMatchObject({ totalOrders: 3, totalCost: 30 });
    expect(h.orders.findLast("BTC/EUR")).toMatchObject({ baseTotal: 0.01, quoteTotal: 100, exchangeOrderId: "o3" });
    expect(h.notifier.messages[0]).toContain("Purchase Completed");
  });

  it("resumes the schedule from the database after a restart instead of buying again", async () => {
    const repo = new OrderRepository(openDatabase(":memory:"));
    const start = Date.UTC(2026, 0, 1);
    repo.insert({
      timestamp: start - DAY / 4,
      symbol: "BTC/EUR",
      base: "BTC",
      quote: "EUR",
      orderType: "market",
      amount: 0.0002,
      price: 50_000,
      cost: 10,
      baseTotal: 0,
      quoteTotal: 0,
      nextOrderInMs: DAY,
      exchangeOrderId: undefined,
      status: "filled",
    });

    const h = harness({ maxSleeps: 1, startAt: start, repo });
    await h.run();

    expect(h.exchange.orders).toHaveLength(0);
    expect(h.sleeps).toEqual([(3 * DAY) / 4]);
  });

  it("notifies once about insufficient funds, retries hourly and reports recovery", async () => {
    const h = harness({ maxSleeps: 4 });
    h.exchange.failures = [
      new ExchangeError("insufficient-funds", "no money"),
      new ExchangeError("insufficient-funds", "no money"),
    ];
    await h.run();

    expect(h.sleeps.slice(0, 2)).toEqual([RETRY_DELAY_MS["insufficient-funds"], RETRY_DELAY_MS["insufficient-funds"]]);
    expect(h.notifier.messages.filter((m) => m.includes("Insufficient funds"))).toHaveLength(1);
    expect(h.notifier.messages.some((m) => m.includes("Funds available again"))).toBe(true);
    expect(h.exchange.orders).toHaveLength(2);
  });

  it("retries network errors quickly without notifying", async () => {
    const h = harness({ maxSleeps: 2 });
    h.exchange.failures = [new ExchangeError("network", "timeout")];
    await h.run();

    expect(h.sleeps[0]).toBe(RETRY_DELAY_MS.network);
    expect(h.notifier.messages.every((m) => !m.includes("failed"))).toBe(true);
    expect(h.exchange.orders).toHaveLength(1);
  });

  it("retries the initial connection on network errors", async () => {
    const h = harness({ maxSleeps: 2 });
    h.exchange.loadFailures = [new ExchangeError("network", "down")];
    await h.run();

    expect(h.sleeps[0]).toBe(RETRY_DELAY_MS.network);
    expect(h.exchange.orders).toHaveLength(1);
  });

  it("fails fast on non-network connection errors", async () => {
    const h = harness({ maxSleeps: 2 });
    h.exchange.loadFailures = [new ExchangeError("other", "Pair not available")];
    await expect(h.run()).rejects.toThrow("Pair not available");
  });

  it("does not buy twice when the database write fails after an executed order", async () => {
    const repo = new OrderRepository(openDatabase(":memory:"));
    repo.insert = () => {
      throw new Error("SQLITE_READONLY");
    };
    const h = harness({ maxSleeps: 2, repo });
    await h.run();

    expect(h.exchange.orders).toHaveLength(2); // one per day, not one per loop
    expect(h.sleeps).toEqual([DAY, DAY]);
    expect(h.notifier.messages[0]).toContain("could not be saved");
  });

  it("reports status for the /status command", async () => {
    const h = harness({ maxSleeps: 1 });
    await h.run();
    expect(h.bot.status()).toMatchObject({ state: "stopped", lastOrder: { exchangeOrderId: "o1" } });
  });
});

describe("referencePrice", () => {
  it("uses the ask for market and the bid for limit orders", () => {
    expect(referencePrice(TICKER, "market")).toBe(50_000);
    expect(referencePrice(TICKER, "limit")).toBe(49_990);
  });

  it("falls back to the last price", () => {
    expect(referencePrice({ ...TICKER, ask: undefined, bid: undefined }, "market")).toBe(50_000);
    expect(referencePrice({ ...TICKER, ask: undefined, bid: undefined, last: undefined }, "limit")).toBeUndefined();
  });
});
