import type { OrderSizeConfig } from "../config.js";
import type { MarketInfo } from "./types.js";

export class OrderSizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrderSizeError";
  }
}

/** Number of decimal places of a step such as `0.001` (→ 3) or `1e-8` (→ 8). */
export function decimalsOf(step: number): number {
  if (!Number.isFinite(step) || Number.isInteger(step)) return 0;
  const text = step.toString();
  const exponent = /e-(\d+)$/.exec(text);
  if (exponent?.[1] !== undefined) {
    const mantissaDecimals = text.split("e")[0]?.split(".")[1]?.length ?? 0;
    return Number(exponent[1]) + mantissaDecimals;
  }
  return text.split(".")[1]?.length ?? 0;
}

/** Rounds `value` up to the next multiple of `step`, tolerating floating point noise. */
export function ceilToStep(value: number, step: number | undefined): number {
  if (step === undefined || step <= 0) return value;
  const multiples = Math.ceil(value / step - 1e-9);
  return Number((multiples * step).toFixed(decimalsOf(step)));
}

/**
 * Determines how much base currency to buy per order, before exchange-specific rounding.
 *
 * Priority:
 *  1. a fixed base amount (`MIN_BASE_AMOUNT`)
 *  2. a fixed quote amount (`MIN_QUOTE_AMOUNT`) converted at `price`
 *  3. the exchange's minimum order cost converted at `price`
 *  4. the exchange's minimum order amount
 *
 * Quote-derived amounts are rounded up to the market's amount step and never fall below
 * the exchange's minimum amount, so the order is always accepted.
 */
export function resolveOrderAmount(market: MarketInfo, price: number, size: OrderSizeConfig): number {
  if (size.baseAmount !== undefined) return size.baseAmount;

  if (!(price > 0)) throw new OrderSizeError(`Cannot size order: invalid price ${price}`);

  const fromQuote = (quoteAmount: number): number =>
    Math.max(ceilToStep(quoteAmount / price, market.amountStep), market.minAmount ?? 0);

  if (size.quoteAmount !== undefined) return fromQuote(size.quoteAmount);
  if (market.minCost !== undefined && market.minCost > 0) return fromQuote(market.minCost);
  if (market.minAmount !== undefined && market.minAmount > 0) return market.minAmount;

  throw new OrderSizeError(
    `${market.symbol} reports no minimum order size. Set MIN_QUOTE_AMOUNT or MIN_BASE_AMOUNT to define the order size.`,
  );
}
