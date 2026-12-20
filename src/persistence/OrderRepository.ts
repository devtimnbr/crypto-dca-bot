import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { OrderType } from "../config.js";
import type { OrderSummary } from "../domain/statistics.js";
import type { NewOrderRecord, OrderRecord, OrderStatus } from "../domain/types.js";

type Row = Record<string, SQLOutputValue>;

const COLUMNS = `
  id, timestamp, symbol, base, quote, order_type, amount, price, cost,
  base_total, quote_total, next_order_in_ms, exchange_order_id, status
`;

function num(row: Row, key: string): number {
  const value = row[key];
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  throw new TypeError(`Column ${key} is not numeric`);
}

function str(row: Row, key: string): string {
  const value = row[key];
  if (typeof value === "string") return value;
  throw new TypeError(`Column ${key} is not text`);
}

const ORDER_TYPES: readonly OrderType[] = ["market", "limit"];
const STATUSES: readonly OrderStatus[] = ["filled", "open", "unknown"];

function toOrderRecord(row: Row): OrderRecord {
  const orderType = str(row, "order_type");
  const status = str(row, "status");
  const exchangeOrderId = row.exchange_order_id;
  return {
    id: num(row, "id"),
    timestamp: num(row, "timestamp"),
    symbol: str(row, "symbol"),
    base: str(row, "base"),
    quote: str(row, "quote"),
    orderType: ORDER_TYPES.includes(orderType as OrderType) ? (orderType as OrderType) : "market",
    amount: num(row, "amount"),
    price: num(row, "price"),
    cost: num(row, "cost"),
    baseTotal: num(row, "base_total"),
    quoteTotal: num(row, "quote_total"),
    nextOrderInMs: num(row, "next_order_in_ms"),
    exchangeOrderId: typeof exchangeOrderId === "string" ? exchangeOrderId : undefined,
    status: STATUSES.includes(status as OrderStatus) ? (status as OrderStatus) : "unknown",
  };
}

/** Persists executed DCA orders. All queries are scoped to a trading pair. */
export class OrderRepository {
  constructor(private readonly db: DatabaseSync) {}

  insert(order: NewOrderRecord): OrderRecord {
    const result = this.db
      .prepare(
        `INSERT INTO orders (
          timestamp, symbol, base, quote, order_type, amount, price, cost,
          base_total, quote_total, next_order_in_ms, exchange_order_id, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        order.timestamp,
        order.symbol,
        order.base,
        order.quote,
        order.orderType,
        order.amount,
        order.price,
        order.cost,
        order.baseTotal,
        order.quoteTotal,
        order.nextOrderInMs,
        order.exchangeOrderId ?? null,
        order.status,
      );
    return { ...order, id: Number(result.lastInsertRowid) };
  }

  /** Updates the balance snapshot after the order was persisted. */
  updateBalances(id: number, baseTotal: number, quoteTotal: number): void {
    this.db.prepare("UPDATE orders SET base_total = ?, quote_total = ? WHERE id = ?").run(baseTotal, quoteTotal, id);
  }

  findLast(symbol: string): OrderRecord | undefined {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM orders WHERE symbol = ? ORDER BY timestamp DESC, id DESC LIMIT 1`)
      .get(symbol);
    return row ? toOrderRecord(row) : undefined;
  }

  findRecent(symbol: string, limit: number): OrderRecord[] {
    return this.db
      .prepare(`SELECT ${COLUMNS} FROM orders WHERE symbol = ? ORDER BY timestamp DESC, id DESC LIMIT ?`)
      .all(symbol, limit)
      .map(toOrderRecord);
  }

  findSince(symbol: string, since: number): OrderRecord[] {
    return this.db
      .prepare(`SELECT ${COLUMNS} FROM orders WHERE symbol = ? AND timestamp >= ? ORDER BY timestamp DESC, id DESC`)
      .all(symbol, since)
      .map(toOrderRecord);
  }

  summary(symbol: string): OrderSummary | undefined {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total_orders, TOTAL(amount) AS total_amount, TOTAL(cost) AS total_cost,
                MIN(timestamp) AS first_order_at, MAX(timestamp) AS last_order_at
         FROM orders WHERE symbol = ?`,
      )
      .get(symbol);
    if (!row || num(row, "total_orders") === 0) return undefined;

    const totalAmount = num(row, "total_amount");
    const totalCost = num(row, "total_cost");
    return {
      totalOrders: num(row, "total_orders"),
      totalAmount,
      totalCost,
      averagePrice: totalAmount > 0 ? totalCost / totalAmount : 0,
      firstOrderAt: num(row, "first_order_at"),
      lastOrderAt: num(row, "last_order_at"),
    };
  }
}
