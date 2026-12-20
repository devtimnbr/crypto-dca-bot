import type { DisplayConfig } from "../config.js";
import { groupByPeriod, periodStart } from "../domain/statistics.js";
import type { MarketInfo } from "../domain/types.js";
import type { ExchangeClient } from "../exchange/ExchangeClient.js";
import * as messages from "../notifications/messages.js";
import type { Commands } from "../notifications/Notifier.js";
import type { OrderRepository } from "../persistence/OrderRepository.js";
import type { DcaBot } from "./DcaBot.js";

export interface CommandDependencies {
  readonly market: MarketInfo;
  readonly display: DisplayConfig;
  readonly bot: Pick<DcaBot, "status">;
  readonly exchange: Pick<ExchangeClient, "fetchBalance" | "fetchTicker">;
  readonly orders: OrderRepository;
}

const RECENT_ORDERS = 10;
const DAYS = 7;
const MONTHS = 6;

/** Interactive Telegram commands. Each returns an HTML reply. */
export function createCommands({ market, display, bot, exchange, orders }: CommandDependencies): Commands {
  const ctx = { market, display };

  const periodReport = (unit: "day" | "month", count: number, title: string): string => {
    const now = new Date();
    const since = periodStart(unit, count, now).getTime();
    return messages.periodMessage(ctx, title, groupByPeriod(orders.findSince(market.symbol, since), unit, count, now));
  };

  return {
    status: {
      description: "Bot state and next order",
      run: () => Promise.resolve(messages.statusMessage(ctx, bot.status())),
    },
    balance: {
      description: "Current exchange balance",
      run: async () => messages.balanceMessage(ctx, await exchange.fetchBalance(market)),
    },
    stats: {
      description: "Totals, average price and performance",
      run: async () => {
        const ticker = await exchange.fetchTicker(market.symbol).catch(() => undefined);
        return messages.statsMessage(ctx, orders.summary(market.symbol), ticker);
      },
    },
    recent: {
      description: `Last ${RECENT_ORDERS} orders`,
      run: () => Promise.resolve(messages.recentOrdersMessage(ctx, orders.findRecent(market.symbol, RECENT_ORDERS))),
    },
    daily: {
      description: `Purchases of the last ${DAYS} days`,
      run: () => Promise.resolve(periodReport("day", DAYS, `Last ${DAYS} days`)),
    },
    monthly: {
      description: `Purchases of the last ${MONTHS} months`,
      run: () => Promise.resolve(periodReport("month", MONTHS, `Last ${MONTHS} months`)),
    },
  };
}
