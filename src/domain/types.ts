import type { OrderType } from "../config.js";

/** The subset of exchange market metadata the bot needs. */
export interface MarketInfo {
  readonly symbol: string;
  readonly base: string;
  readonly quote: string;
  /** Smallest amount increment (tick size) in base currency, if known. */
  readonly amountStep: number | undefined;
  /** Minimum order amount in base currency, if the exchange reports one. */
  readonly minAmount: number | undefined;
  /** Minimum order cost in quote currency, if the exchange reports one. */
  readonly minCost: number | undefined;
}

export interface Ticker {
  readonly bid: number | undefined;
  readonly ask: number | undefined;
  readonly last: number | undefined;
  readonly change: number | undefined;
  readonly percentage: number | undefined;
  readonly high: number | undefined;
  readonly low: number | undefined;
  readonly baseVolume: number | undefined;
}

export interface Balance {
  readonly base: number;
  readonly quote: number;
}

/**
 * `filled`: the exchange confirmed the fill.
 * `open`: limit order resting on the book.
 * `unknown`: the exchange did not report fill details; amount/price are our best estimate.
 */
export type OrderStatus = "filled" | "open" | "unknown";

export interface PlacedOrder {
  readonly exchangeOrderId: string | undefined;
  readonly amount: number;
  readonly price: number;
  readonly cost: number;
  readonly status: OrderStatus;
}

export interface OrderRecord {
  readonly id: number;
  readonly timestamp: number;
  readonly symbol: string;
  readonly base: string;
  readonly quote: string;
  readonly orderType: OrderType;
  readonly amount: number;
  readonly price: number;
  readonly cost: number;
  readonly baseTotal: number;
  readonly quoteTotal: number;
  readonly nextOrderInMs: number;
  readonly exchangeOrderId: string | undefined;
  readonly status: OrderStatus;
}

export type NewOrderRecord = Omit<OrderRecord, "id">;
