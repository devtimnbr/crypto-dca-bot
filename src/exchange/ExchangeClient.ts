import type { OrderType } from "../config.js";
import type { Balance, MarketInfo, PlacedOrder, Ticker } from "../domain/types.js";

/**
 * `insufficient-funds`: not enough quote currency.
 * `network`: transient connectivity, rate limit or exchange maintenance problem — retry soon.
 * `auth`: API key invalid or missing permissions.
 * `invalid-order`: the exchange rejected the order parameters (e.g. below minimum size).
 * `other`: anything else.
 */
export type ExchangeErrorKind = "insufficient-funds" | "network" | "auth" | "invalid-order" | "other";

export class ExchangeError extends Error {
  constructor(
    public readonly kind: ExchangeErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ExchangeError";
  }
}

export interface BuyOrderRequest {
  readonly symbol: string;
  readonly type: OrderType;
  /** Base currency amount, already rounded with `roundAmount`. */
  readonly amount: number;
  /** Limit price, or the reference price for market orders (some exchanges require it). */
  readonly price: number;
}

/** Everything the bot needs from an exchange. Implementations throw `ExchangeError`. */
export interface ExchangeClient {
  readonly id: string;
  loadMarket(symbol: string): Promise<MarketInfo>;
  fetchTicker(symbol: string): Promise<Ticker>;
  fetchBalance(market: MarketInfo): Promise<Balance>;
  /** Rounds an amount to the precision the exchange accepts for `symbol`. */
  roundAmount(symbol: string, amount: number): number;
  createBuyOrder(request: BuyOrderRequest): Promise<PlacedOrder>;
}
