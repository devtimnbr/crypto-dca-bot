/**
 * Delay until the next order so that the whole budget is spent evenly over the DCA duration:
 * spending `cost` now "uses up" `cost / budget` of the duration.
 */
export function nextOrderDelayMs(cost: number, budget: number, durationMs: number): number {
  if (!(cost > 0) || !(budget > 0) || !(durationMs > 0)) return durationMs > 0 ? durationMs : 0;
  return Math.round((cost * durationMs) / budget);
}

/** Milliseconds until the next order is due, given the last persisted order. `0` means "now". */
export function msUntilNextOrder(
  lastOrder: { readonly timestamp: number; readonly nextOrderInMs: number } | undefined,
  now: number,
): number {
  if (!lastOrder) return 0;
  return Math.max(0, lastOrder.timestamp + lastOrder.nextOrderInMs - now);
}

/**
 * Estimates when the remaining quote balance runs out if the bot keeps buying `cost`
 * every `intervalMs`. Returns `undefined` if the inputs make no projection possible.
 */
export function projectBudgetDepletion(
  quoteBalance: number,
  cost: number,
  intervalMs: number,
): { remainingOrders: number; remainingMs: number } | undefined {
  if (!(cost > 0) || !(intervalMs > 0) || !(quoteBalance >= 0)) return undefined;
  const remainingOrders = Math.floor(quoteBalance / cost);
  return { remainingOrders, remainingMs: remainingOrders * intervalMs };
}
