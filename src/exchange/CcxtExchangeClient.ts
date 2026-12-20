import ccxt, { type Exchange, type Market, type MarketInterface, type Order } from "ccxt";
import type { ExchangeConfig } from "../config.js";
import type { Balance, MarketInfo, PlacedOrder, Ticker } from "../domain/types.js";
import type { Logger } from "../logger.js";
import { errorMessage } from "../utils/format.js";
import { ExchangeError, type BuyOrderRequest, type ExchangeClient, type ExchangeErrorKind } from "./ExchangeClient.js";

type ExchangeConstructor = new (options: Record<string, unknown>) => Exchange;

/** Maps CCXT's error hierarchy onto the bot's error kinds. Order matters: most specific first. */
export function classifyCcxtError(error: unknown): ExchangeErrorKind {
  if (error instanceof ccxt.InsufficientFunds) return "insufficient-funds";
  if (error instanceof ccxt.AuthenticationError) return "auth";
  if (error instanceof ccxt.InvalidOrder) return "invalid-order";
  if (error instanceof ccxt.NetworkError) return "network";
  return "other";
}

/** Upper bound for trusting the reported fill of a market order, relative to the requested amount. */
const MAX_PLAUSIBLE_FILL_RATIO = 2;

/**
 * Normalizes the order CCXT returned. Exchanges differ wildly in what they report right after
 * order creation, so we fall back to the requested amount/price when fill data is missing or implausible.
 */
export function toPlacedOrder(order: Partial<Order>, request: BuyOrderRequest): PlacedOrder {
  const exchangeOrderId = order.id ?? undefined;
  const estimate = (status: PlacedOrder["status"]): PlacedOrder => ({
    exchangeOrderId,
    amount: request.amount,
    price: request.price,
    cost: request.amount * request.price,
    status,
  });

  if (request.type === "limit") {
    return estimate(order.status === "closed" ? "filled" : "open");
  }

  const filled = order.filled ?? 0;
  const price = order.average ?? order.price ?? 0;
  const plausible = filled > 0 && filled <= request.amount * MAX_PLAUSIBLE_FILL_RATIO && price > 0;
  if (!plausible) return estimate("unknown");

  const cost = order.cost !== undefined && order.cost > 0 ? order.cost : filled * price;
  return { exchangeOrderId, amount: filled, price, cost, status: "filled" };
}

const toNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

export class CcxtExchangeClient implements ExchangeClient {
  private readonly exchange: Exchange;

  constructor(
    config: ExchangeConfig,
    private readonly logger: Logger,
  ) {
    const ExchangeClass = (ccxt as unknown as Record<string, ExchangeConstructor | undefined>)[config.id];
    if (!ExchangeClass) throw new ExchangeError("other", `Unknown exchange "${config.id}"`);

    this.exchange = new ExchangeClass({
      apiKey: config.apiKey,
      secret: config.secret,
      ...(config.password !== undefined && { password: config.password }),
      enableRateLimit: true,
    });

    if (config.sandbox) {
      try {
        this.exchange.setSandboxMode(true);
      } catch (error) {
        throw new ExchangeError("other", `${config.id} does not offer a sandbox: ${errorMessage(error)}`, {
          cause: error,
        });
      }
    }
  }

  get id(): string {
    return this.exchange.id;
  }

  async loadMarket(symbol: string): Promise<MarketInfo> {
    const markets = await this.call("load markets", () => this.exchange.loadMarkets());
    const market: Market | undefined = markets[symbol];
    if (!market) throw new ExchangeError("other", `Pair ${symbol} is not available on ${this.id}`);

    return {
      symbol: market.symbol,
      base: market.base,
      quote: market.quote,
      amountStep: this.amountStep(market),
      minAmount: toNumber(market.limits.amount?.min),
      minCost: toNumber(market.limits.cost?.min),
    };
  }

  async fetchTicker(symbol: string): Promise<Ticker> {
    const ticker = await this.call("fetch ticker", () => this.exchange.fetchTicker(symbol));
    return {
      bid: toNumber(ticker.bid),
      ask: toNumber(ticker.ask),
      last: toNumber(ticker.last),
      change: toNumber(ticker.change),
      percentage: toNumber(ticker.percentage),
      high: toNumber(ticker.high),
      low: toNumber(ticker.low),
      baseVolume: toNumber(ticker.baseVolume),
    };
  }

  async fetchBalance(market: MarketInfo): Promise<Balance> {
    const balance = await this.call("fetch balance", () => this.exchange.fetchBalance());
    return {
      base: toNumber(balance[market.base]?.total) ?? 0,
      quote: toNumber(balance[market.quote]?.total) ?? 0,
    };
  }

  roundAmount(symbol: string, amount: number): number {
    return Number(this.exchange.amountToPrecision(symbol, amount));
  }

  async createBuyOrder(request: BuyOrderRequest): Promise<PlacedOrder> {
    const { symbol, type, amount, price } = request;
    const order = await this.call("create order", () => this.exchange.createOrder(symbol, type, "buy", amount, price));

    // Many exchanges return only an id for market orders; ask once for the fill details.
    let resolved: Order = order;
    if (type === "market" && !(order.filled && order.filled > 0) && order.id && this.exchange.has.fetchOrder) {
      try {
        resolved = await this.exchange.fetchOrder(order.id, symbol);
      } catch (error) {
        this.logger.warn("Could not fetch fill details, using estimate", { orderId: order.id, error });
      }
    }

    return toPlacedOrder(resolved, request);
  }

  private amountStep(market: MarketInterface): number | undefined {
    const precision = toNumber(market.precision.amount);
    if (precision === undefined) return undefined;
    if (this.exchange.precisionMode === ccxt.TICK_SIZE) return precision;
    if (this.exchange.precisionMode === ccxt.DECIMAL_PLACES) return 10 ** -precision;
    return undefined;
  }

  private async call<T>(action: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof ExchangeError) throw error;
      throw new ExchangeError(classifyCcxtError(error), `${this.id}: ${action} failed: ${errorMessage(error)}`, {
        cause: error,
      });
    }
  }
}
