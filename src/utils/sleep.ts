/** Largest delay `setTimeout` accepts without overflowing (~24.8 days). */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Sleeps for `ms` milliseconds. Resolves early (without throwing) when `signal` aborts,
 * so callers can check `signal.aborted` afterwards. Handles delays beyond the timer limit.
 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted || ms <= 0) {
      resolve();
      return;
    }

    let remaining = ms;
    let timer: NodeJS.Timeout;

    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };

    const schedule = (): void => {
      const chunk = Math.min(remaining, MAX_TIMEOUT_MS);
      timer = setTimeout(() => {
        remaining -= chunk;
        if (remaining > 0) {
          schedule();
        } else {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        }
      }, chunk);
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    schedule();
  });
}
