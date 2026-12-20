import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { NewOrderRecord } from "../src/domain/types.js";
import { migrate, openDatabase, SCHEMA_VERSION } from "../src/persistence/database.js";
import { OrderRepository } from "../src/persistence/OrderRepository.js";

const order = (overrides: Partial<NewOrderRecord> = {}): NewOrderRecord => ({
  timestamp: 1_000,
  symbol: "BTC/EUR",
  base: "BTC",
  quote: "EUR",
  orderType: "market",
  amount: 0.001,
  price: 50_000,
  cost: 50,
  baseTotal: 0.5,
  quoteTotal: 200,
  nextOrderInMs: 86_400_000,
  exchangeOrderId: "abc",
  status: "filled",
  ...overrides,
});

describe("migrations", () => {
  it("upgrades a v2.x database without losing orders", () => {
    const db = new DatabaseSync(":memory:");
    // Exact schema written by v2.x (sqlite3 package)
    db.exec(`
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp INTEGER NOT NULL, symbol TEXT NOT NULL,
        base TEXT NOT NULL, quote TEXT NOT NULL, order_type TEXT NOT NULL, amount REAL NOT NULL,
        price REAL NOT NULL, cost REAL NOT NULL, base_total REAL NOT NULL, quote_total REAL NOT NULL,
        next_order_in_ms INTEGER NOT NULL
      );
      INSERT INTO orders (timestamp, symbol, base, quote, order_type, amount, price, cost, base_total, quote_total, next_order_in_ms)
      VALUES (1700000000000, 'BTC/EUR', 'BTC', 'EUR', 'market', 0.0002, 40000, 8, 0.1, 100, 3600000);
    `);

    migrate(db);

    expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(SCHEMA_VERSION);
    const last = new OrderRepository(db).findLast("BTC/EUR");
    expect(last).toMatchObject({ amount: 0.0002, cost: 8, status: "filled", exchangeOrderId: undefined });
  });

  it("is idempotent", () => {
    const db = openDatabase(":memory:");
    expect(() => {
      migrate(db);
    }).not.toThrow();
  });

  it("refuses databases from a newer version", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    expect(() => {
      migrate(db);
    }).toThrow(/newer/);
  });
});

describe("OrderRepository", () => {
  const setup = () => new OrderRepository(openDatabase(":memory:"));

  it("round-trips orders", () => {
    const repo = setup();
    const saved = repo.insert(order());
    expect(saved.id).toBeGreaterThan(0);
    expect(repo.findLast("BTC/EUR")).toEqual(saved);
  });

  it("scopes queries to the pair", () => {
    const repo = setup();
    repo.insert(order({ symbol: "ETH/EUR", base: "ETH", timestamp: 5_000 }));
    repo.insert(order({ timestamp: 2_000 }));
    expect(repo.findLast("BTC/EUR")?.timestamp).toBe(2_000);
    expect(repo.summary("BTC/EUR")?.totalOrders).toBe(1);
  });

  it("computes a volume weighted average price", () => {
    const repo = setup();
    repo.insert(order({ amount: 1, price: 100, cost: 100, timestamp: 1 }));
    repo.insert(order({ amount: 3, price: 200, cost: 600, timestamp: 2 }));
    // Unweighted AVG(price) would say 150; the correct average cost is 700 / 4 = 175.
    expect(repo.summary("BTC/EUR")).toEqual({
      totalOrders: 2,
      totalAmount: 4,
      totalCost: 700,
      averagePrice: 175,
      firstOrderAt: 1,
      lastOrderAt: 2,
    });
  });

  it("returns undefined summary without orders", () => {
    expect(setup().summary("BTC/EUR")).toBeUndefined();
  });

  it("finds recent orders and orders since a timestamp, newest first", () => {
    const repo = setup();
    for (const timestamp of [1, 2, 3, 4]) repo.insert(order({ timestamp }));
    expect(repo.findRecent("BTC/EUR", 2).map((o) => o.timestamp)).toEqual([4, 3]);
    expect(repo.findSince("BTC/EUR", 3).map((o) => o.timestamp)).toEqual([4, 3]);
  });

  it("updates the balance snapshot", () => {
    const repo = setup();
    const saved = repo.insert(order({ baseTotal: 0, quoteTotal: 0 }));
    repo.updateBalances(saved.id, 1.5, 42);
    expect(repo.findLast("BTC/EUR")).toMatchObject({ baseTotal: 1.5, quoteTotal: 42 });
  });
});
