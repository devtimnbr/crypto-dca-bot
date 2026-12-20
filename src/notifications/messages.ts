import type { DcaConfig, DisplayConfig } from "../config.js";
import { projectBudgetDepletion } from "../domain/schedule.js";
import { computePerformance, type OrderSummary, type PeriodStats } from "../domain/statistics.js";
import type { Balance, MarketInfo, OrderRecord, Ticker } from "../domain/types.js";
import { formatDuration } from "../utils/duration.js";
import { escapeHtml, formatDate, formatDateTime, formatNumber, formatPercent, formatSigned } from "../utils/format.js";

/** All formatters produce Telegram HTML. Every dynamic string goes through `escapeHtml`. */

const DIVIDER = "━━━━━━━━━━━━━━━━━━";

export interface MessageContext {
  readonly market: MarketInfo;
  readonly display: DisplayConfig;
}

const lines = (...parts: (string | false | undefined)[]): string =>
  parts.filter((part): part is string => typeof part === "string").join("\n");

function amounts({ market, display }: MessageContext) {
  const base = escapeHtml(market.base);
  const quote = escapeHtml(market.quote);
  return {
    base: (value: number) => `${formatNumber(value, display.baseDecimals)} ${base}`,
    quote: (value: number) => `${formatNumber(value, display.quoteDecimals)} ${quote}`,
  };
}

export function startupMessage(
  ctx: MessageContext,
  info: { exchangeId: string; sandbox: boolean; dca: DcaConfig; version: string },
): string {
  const fmt = amounts(ctx);
  return lines(
    `🤖 <b>Crypto DCA Bot v${escapeHtml(info.version)} started</b>`,
    "",
    `Exchange: <b>${escapeHtml(info.exchangeId)}</b>${info.sandbox ? " (sandbox)" : ""}`,
    `Pair: <b>${escapeHtml(ctx.market.symbol)}</b> · ${info.dca.orderType} orders`,
    `Plan: <b>${fmt.quote(info.dca.budget)}</b> every <b>${formatDuration(info.dca.durationMs)}</b>`,
  );
}

export function orderMessage(
  ctx: MessageContext,
  order: OrderRecord,
  balance: Balance | undefined,
  pendingNote?: string,
): string {
  const fmt = amounts(ctx);
  const projection = balance && projectBudgetDepletion(balance.quote, order.cost, order.nextOrderInMs);
  const title = order.status === "open" ? "📝 <b>Limit Order Placed</b>" : "💰 <b>Purchase Completed</b>";

  return lines(
    title,
    "",
    "<b>📊 Order</b>",
    DIVIDER,
    `🛒 <b>Amount:</b> ${fmt.base(order.amount)}`,
    `📍 <b>Price:</b> ${fmt.quote(order.price)}`,
    `💵 <b>Cost:</b> ${fmt.quote(order.cost)}`,
    order.status === "unknown" && "⚠️ <i>Exchange reported no fill details — values are estimated.</i>",
    pendingNote !== undefined && `⚠️ <i>${escapeHtml(pendingNote)}</i>`,
    "",
    balance && "<b>🏦 Balance</b>",
    balance && DIVIDER,
    balance && fmt.base(balance.base),
    balance && fmt.quote(balance.quote),
    balance && "",
    "<b>⏰ Schedule</b>",
    DIVIDER,
    `⏭ <b>Next order:</b> ${formatDateTime(order.timestamp + order.nextOrderInMs)} (in ${formatDuration(order.nextOrderInMs)})`,
    projection &&
      `📅 <b>Funds last until:</b> ${formatDate(order.timestamp + projection.remainingMs)} (${projection.remainingOrders} orders)`,
  );
}

export function insufficientFundsMessage(ctx: MessageContext, retryInMs: number): string {
  return lines(
    "🟥 <b>Insufficient funds</b>",
    "",
    `Top up your ${escapeHtml(ctx.market.quote)} balance. The bot retries every ${formatDuration(retryInMs)} and will continue automatically.`,
  );
}

export function fundsRestoredMessage(): string {
  return "🟩 <b>Funds available again</b> — DCA resumed.";
}

export function authErrorMessage(detail: string): string {
  return lines(
    "🔐 <b>Exchange rejected the API key</b>",
    "",
    escapeHtml(detail),
    "",
    "Check the key, its trading permission and IP whitelist. The bot keeps retrying.",
  );
}

export function problemMessage(detail: string, retryInMs: number): string {
  return lines(
    "⚠️ <b>Order attempt failed</b>",
    "",
    escapeHtml(detail),
    "",
    `Retrying every ${formatDuration(retryInMs)}. You will be notified when it works again.`,
  );
}

export function recoveredMessage(): string {
  return "✅ <b>Back to normal</b> — the last order went through.";
}

export function balanceMessage(ctx: MessageContext, balance: Balance): string {
  const fmt = amounts(ctx);
  return lines("💼 <b>Balance</b>", DIVIDER, `🪙 ${fmt.base(balance.base)}`, `💵 ${fmt.quote(balance.quote)}`);
}

export interface StatusInfo {
  readonly state: string;
  readonly nextOrderAt: number | undefined;
  readonly lastOrder: OrderRecord | undefined;
  readonly startedAt: number;
}

export function statusMessage(ctx: MessageContext, status: StatusInfo, now: number = Date.now()): string {
  const fmt = amounts(ctx);
  return lines(
    `🟢 <b>Bot is running</b> (${escapeHtml(status.state)})`,
    DIVIDER,
    `Pair: <b>${escapeHtml(ctx.market.symbol)}</b>`,
    `Uptime: ${formatDuration(now - status.startedAt)}`,
    status.nextOrderAt !== undefined &&
      `Next order: ${formatDateTime(status.nextOrderAt)} (in ${formatDuration(status.nextOrderAt - now)})`,
    status.lastOrder &&
      `Last order: ${formatDateTime(status.lastOrder.timestamp)} · ${fmt.base(status.lastOrder.amount)} for ${fmt.quote(status.lastOrder.cost)}`,
  );
}

export function statsMessage(
  ctx: MessageContext,
  summary: OrderSummary | undefined,
  ticker: Ticker | undefined,
): string {
  if (!summary) return "📊 <b>No orders yet</b>\n\nStatistics appear after the first purchase.";

  const fmt = amounts(ctx);
  const price = ticker?.last ?? ticker?.bid;
  const performance = price !== undefined ? computePerformance(summary, price) : undefined;
  const trend = (value: number): string => (value >= 0 ? "🟢" : "🔴");

  return lines(
    `📊 <b>Statistics ${escapeHtml(ctx.market.symbol)}</b>`,
    DIVIDER,
    `🔸 Orders: <b>${summary.totalOrders}</b>`,
    `💰 Invested: <b>${fmt.quote(summary.totalCost)}</b>`,
    `🪙 Acquired: <b>${fmt.base(summary.totalAmount)}</b>`,
    `📊 Avg. price: <b>${fmt.quote(summary.averagePrice)}</b>`,
    `📅 Since: ${formatDate(summary.firstOrderAt)} · last ${formatDate(summary.lastOrderAt)}`,
    price !== undefined && "",
    price !== undefined && "<b>💹 Market</b>",
    price !== undefined && DIVIDER,
    price !== undefined && `💵 Price: <b>${fmt.quote(price)}</b>`,
    ticker?.percentage !== undefined &&
      `${trend(ticker.percentage)} 24h: ${formatPercent(ticker.percentage)}${ticker.change !== undefined ? ` (${formatSigned(ticker.change, ctx.display.quoteDecimals)})` : ""}`,
    ticker?.low !== undefined &&
      ticker.high !== undefined &&
      `↕️ 24h range: ${fmt.quote(ticker.low)} – ${fmt.quote(ticker.high)}`,
    performance && "",
    performance && "<b>💼 Performance of DCA purchases</b>",
    performance && DIVIDER,
    performance && `💰 Value: <b>${fmt.quote(performance.currentValue)}</b>`,
    performance &&
      `${trend(performance.profit)} P&amp;L: <b>${formatSigned(performance.profit, ctx.display.quoteDecimals)} ${escapeHtml(ctx.market.quote)} (${formatPercent(performance.profitPercent)})</b>`,
    performance && `📏 Price vs. avg: ${formatPercent(performance.priceVsAveragePercent)}`,
  );
}

const STATUS_LABEL: Record<OrderRecord["status"], string> = { filled: "", open: " · open", unknown: " · est." };

export function recentOrdersMessage(ctx: MessageContext, orders: readonly OrderRecord[]): string {
  if (orders.length === 0) return "📋 <b>No orders yet</b>";
  const fmt = amounts(ctx);
  return lines(
    `📋 <b>Last ${orders.length} orders</b>`,
    DIVIDER,
    ...orders.map(
      (order) =>
        `🔸 <b>${formatDateTime(order.timestamp)}</b>${STATUS_LABEL[order.status]}\n    ${fmt.base(order.amount)} @ ${fmt.quote(order.price)} = ${fmt.quote(order.cost)}`,
    ),
  );
}

export function periodMessage(ctx: MessageContext, title: string, periods: readonly PeriodStats[]): string {
  const fmt = amounts(ctx);
  return lines(
    `📅 <b>${escapeHtml(title)}</b>`,
    DIVIDER,
    ...periods.map((p) =>
      p.orders === 0
        ? `🔸 <b>${p.period}</b> — no orders`
        : `🔸 <b>${p.period}</b> — ${p.orders}× · ${fmt.quote(p.cost)} → ${fmt.base(p.amount)}`,
    ),
  );
}
