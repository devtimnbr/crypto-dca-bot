import type { DcaConfig, DisplayConfig } from "../config.js";
import { msUntilNextOrder, nextOrderDelayMs } from "../domain/schedule.js";
import { OrderSizeError, resolveOrderAmount } from "../domain/sizing.js";
import type { Balance, MarketInfo, OrderRecord, Ticker } from "../domain/types.js";
import { ExchangeError, type ExchangeClient, type ExchangeErrorKind } from "../exchange/ExchangeClient.js";
import type { Logger } from "../logger.js";
import * as messages from "../notifications/messages.js";
import type { Notifier } from "../notifications/Notifier.js";
import type { OrderRepository } from "../persistence/OrderRepository.js";
import { formatDuration } from "../utils/duration.js";
import { errorMessage, formatDateTime } from "../utils/format.js";
import { sleep as defaultSleep } from "../utils/sleep.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** How long to wait before retrying after each kind of failure. */
export const RETRY_DELAY_MS: Readonly<Record<ExchangeErrorKind, number>> = {
  "insufficient-funds": HOUR,
  network: 30_000,
  auth: HOUR,
  "invalid-order": HOUR,
  other: 5 * MINUTE,
};

export type BotState = "starting" | "waiting" | "ordering" | "retrying" | "stopped";

export interface DcaBotOptions {
  readonly dca: DcaConfig;
  readonly display: DisplayConfig;
  readonly exchange: ExchangeClient;
  readonly orders: OrderRepository;
  readonly notifier: Notifier;
  readonly logger: Logger;
  readonly now?: () => number;
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

interface Schedule {
  readonly timestamp: number;
  readonly nextOrderInMs: number;
}

function toErrorKind(error: unknown): ExchangeErrorKind {
  if (error instanceof ExchangeError) return error.kind;
  if (error instanceof OrderSizeError) return "invalid-order";
  return "other";
}

/**
 * Buys a fixed slice of the budget, persists it, waits until the slice's share of the duration
 * has passed, and repeats. The schedule lives in the database, so restarts never double-buy.
 */
export class DcaBot {
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  private readonly startedAt: number;

  private market: MarketInfo | undefined;
  private state: BotState = "starting";
  private nextAttemptAt: number | undefined;
  /** Kind of the problem we already alerted about, so we notify once per incident. */
  private alertedProblem: ExchangeErrorKind | undefined;
  /** In-memory fallback in case an executed order could not be written to the database. */
  private unsavedOrder: Schedule | undefined;

  constructor(private readonly options: DcaBotOptions) {
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? defaultSleep;
    this.startedAt = this.now();
  }

  /** Market metadata; available once `run` has connected to the exchange. */
  get marketInfo(): MarketInfo | undefined {
    return this.market;
  }

  /** Connects to the exchange (retrying transient failures) and returns the market. */
  async connect(signal: AbortSignal): Promise<MarketInfo | undefined> {
    const { exchange, dca, logger } = this.options;
    while (!this.market && !signal.aborted) {
      try {
        this.market = await exchange.loadMarket(dca.pair);
        logger.info("Connected to exchange", { exchange: exchange.id, market: this.market });
      } catch (error) {
        if (toErrorKind(error) !== "network") throw error;
        logger.warn("Exchange unreachable, retrying", { retryInMs: RETRY_DELAY_MS.network, error });
        await this.sleep(RETRY_DELAY_MS.network, signal);
      }
    }
    return this.market;
  }

  /** Runs until `signal` aborts. */
  async run(signal: AbortSignal): Promise<void> {
    const market = await this.connect(signal);
    if (!market) return;

    while (!signal.aborted) {
      let delay: number;
      try {
        delay = this.msUntilNextOrder();
        if (delay === 0) {
          await this.executeOrder(market);
          await this.resolveProblem();
          delay = this.msUntilNextOrder();
        }
        this.state = "waiting";
      } catch (error) {
        delay = await this.handleFailure(market, error);
        this.state = "retrying";
      }

      this.nextAttemptAt = this.now() + delay;
      this.options.logger.info(`Next ${this.state === "retrying" ? "attempt" : "order"} in ${formatDuration(delay)}`, {
        at: formatDateTime(this.nextAttemptAt),
      });
      await this.sleep(delay, signal);
    }

    this.state = "stopped";
  }

  status(): messages.StatusInfo {
    return {
      state: this.state,
      nextOrderAt: this.nextAttemptAt,
      lastOrder: this.market ? this.options.orders.findLast(this.market.symbol) : undefined,
      startedAt: this.startedAt,
    };
  }

  private msUntilNextOrder(): number {
    const { orders, dca } = this.options;
    const fromDb = msUntilNextOrder(orders.findLast(dca.pair), this.now());
    const fromMemory = msUntilNextOrder(this.unsavedOrder, this.now());
    return Math.max(fromDb, fromMemory);
  }

  private async executeOrder(market: MarketInfo): Promise<void> {
    const { exchange, orders, notifier, logger, dca, display } = this.options;
    this.state = "ordering";

    const ticker = await exchange.fetchTicker(market.symbol);
    const price = referencePrice(ticker, dca.orderType);
    if (price === undefined) throw new ExchangeError("network", `No price available for ${market.symbol}`);

    const amount = exchange.roundAmount(market.symbol, resolveOrderAmount(market, price, dca.orderSize));
    if (!(amount > 0)) throw new OrderSizeError(`Order amount rounds to zero at price ${price}`);

    logger.info(`Placing ${dca.orderType} buy order`, { symbol: market.symbol, amount, price });
    const placed = await exchange.createBuyOrder({ symbol: market.symbol, type: dca.orderType, amount, price });

    const timestamp = this.now();
    const nextOrderInMs = nextOrderDelayMs(placed.cost, dca.budget, dca.durationMs);
    this.unsavedOrder = { timestamp, nextOrderInMs };

    let record: OrderRecord;
    try {
      record = orders.insert({
        timestamp,
        symbol: market.symbol,
        base: market.base,
        quote: market.quote,
        orderType: dca.orderType,
        amount: placed.amount,
        price: placed.price,
        cost: placed.cost,
        baseTotal: 0,
        quoteTotal: 0,
        nextOrderInMs,
        exchangeOrderId: placed.exchangeOrderId,
        status: placed.status,
      });
      this.unsavedOrder = undefined;
    } catch (error) {
      // The order is live on the exchange; keep the schedule in memory so we don't buy again.
      logger.error("Order executed but could not be saved to the database", { placed, error });
      record = {
        id: -1,
        timestamp,
        symbol: market.symbol,
        base: market.base,
        quote: market.quote,
        orderType: dca.orderType,
        ...placed,
        baseTotal: 0,
        quoteTotal: 0,
        nextOrderInMs,
      };
    }

    const balance = await this.fetchBalanceSafely(market);
    if (balance && record.id > 0) {
      try {
        orders.updateBalances(record.id, balance.base, balance.quote);
      } catch (error) {
        logger.warn("Could not store balance snapshot", { error });
      }
    }

    logger.info("Order recorded", { ...placed, nextOrderInMs });
    await notifier.notify(
      messages.orderMessage(
        { market, display },
        record,
        balance,
        record.id < 0 ? "Order could not be saved to the database — check disk/permissions." : undefined,
      ),
    );
  }

  private async fetchBalanceSafely(market: MarketInfo): Promise<Balance | undefined> {
    try {
      return await this.options.exchange.fetchBalance(market);
    } catch (error) {
      this.options.logger.warn("Could not fetch balance after order", { error });
      return undefined;
    }
  }

  private async handleFailure(market: MarketInfo, error: unknown): Promise<number> {
    const { logger, notifier, display } = this.options;
    const kind = toErrorKind(error);
    const delay = RETRY_DELAY_MS[kind];
    const detail = errorMessage(error);
    if (kind === "network") {
      logger.warn("Order attempt failed (network)", { retryInMs: delay, error });
    } else {
      logger.error(`Order attempt failed (${kind})`, { retryInMs: delay, error });
    }

    if (kind !== "network" && this.alertedProblem !== kind) {
      this.alertedProblem = kind;
      const ctx = { market, display };
      const message =
        kind === "insufficient-funds"
          ? messages.insufficientFundsMessage(ctx, delay)
          : kind === "auth"
            ? messages.authErrorMessage(detail)
            : messages.problemMessage(detail, delay);
      await notifier.notify(message);
    }
    return delay;
  }

  private async resolveProblem(): Promise<void> {
    if (this.alertedProblem === undefined) return;
    const resolved = this.alertedProblem;
    this.alertedProblem = undefined;
    await this.options.notifier.notify(
      resolved === "insufficient-funds" ? messages.fundsRestoredMessage() : messages.recoveredMessage(),
    );
  }
}

/** Limit orders rest at the bid; market orders are estimated at the ask. */
export function referencePrice(ticker: Ticker, orderType: DcaConfig["orderType"]): number | undefined {
  const candidates = orderType === "limit" ? [ticker.bid, ticker.last] : [ticker.ask, ticker.last, ticker.bid];
  return candidates.find((value): value is number => value !== undefined && value > 0);
}
