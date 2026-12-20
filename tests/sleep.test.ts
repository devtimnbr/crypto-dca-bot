import { describe, expect, it, vi } from "vitest";
import { sleep } from "../src/utils/sleep.js";

describe("sleep", () => {
  it("resolves after the delay", async () => {
    vi.useFakeTimers();
    let done = false;
    const promise = sleep(1_000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(done).toBe(true);
    vi.useRealTimers();
  });

  it("supports delays beyond the 32-bit timer limit", async () => {
    vi.useFakeTimers();
    let done = false;
    const promise = sleep(3_000_000_000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(2_147_483_647);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(3_000_000_000 - 2_147_483_647);
    await promise;
    expect(done).toBe(true);
    vi.useRealTimers();
  });

  it("resolves early when aborted", async () => {
    const controller = new AbortController();
    const promise = sleep(60_000, controller.signal);
    controller.abort();
    await expect(promise).resolves.toBeUndefined();
  });
});
