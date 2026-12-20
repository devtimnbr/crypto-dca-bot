import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";

const base = {
  EXCHANGE_ID: "kraken",
  PUBLIC_KEY: "pub",
  PRIVATE_KEY: "priv",
  PAIR: "BTC/EUR",
  DCA_BUDGET: "300",
  DCA_DURATION: "30d",
};

const issuesOf = (env: Record<string, string>): readonly string[] => {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.issues;
    throw error;
  }
  return [];
};

describe("loadConfig", () => {
  it("maps a minimal environment with defaults", () => {
    const config = loadConfig(base);
    expect(config.exchange).toEqual({
      id: "kraken",
      apiKey: "pub",
      secret: "priv",
      password: undefined,
      sandbox: false,
    });
    expect(config.dca).toEqual({
      pair: "BTC/EUR",
      budget: 300,
      durationMs: 30 * 86_400_000,
      orderType: "market",
      orderSize: { quoteAmount: undefined, baseAmount: undefined },
    });
    expect(config.telegram).toBeUndefined();
    expect(config.display).toEqual({ baseDecimals: 8, quoteDecimals: 2 });
    expect(config.dataDir).toBe("./data");
    expect(config.logLevel).toBe("info");
  });

  it("accepts the v2 variable names unchanged", () => {
    const { DCA_DURATION, ...legacy } = base;
    const config = loadConfig({
      ...legacy,
      DCA_DURATION_IN_MS: "2592000000",
      SANDBOX: "true",
      ORDER_TYPE: "limit",
      MIN_QUOTE_AMOUNT: "10",
      TG_BOT_TOKEN: "token",
      TG_CHAT_ID: "123",
    });
    expect(config.dca.durationMs).toBe(2_592_000_000);
    expect(config.exchange.sandbox).toBe(true);
    expect(config.dca.orderType).toBe("limit");
    expect(config.dca.orderSize.quoteAmount).toBe(10);
    expect(config.telegram).toEqual({ botToken: "token", chatId: "123" });
  });

  it("treats empty strings as unset (as in .env.example)", () => {
    const config = loadConfig({ ...base, TG_BOT_TOKEN: "", TG_CHAT_ID: "", MIN_QUOTE_AMOUNT: "" });
    expect(config.telegram).toBeUndefined();
    expect(config.dca.orderSize.quoteAmount).toBeUndefined();
  });

  it("prefers DCA_DURATION over DCA_DURATION_IN_MS", () => {
    expect(loadConfig({ ...base, DCA_DURATION: "1w", DCA_DURATION_IN_MS: "1000" }).dca.durationMs).toBe(604_800_000);
  });

  it("reports every problem at once", () => {
    const issues = issuesOf({ EXCHANGE_ID: "nope", PAIR: "BTCEUR", DCA_BUDGET: "-5" });
    expect(issues.join("\n")).toMatch(/EXCHANGE_ID/);
    expect(issues.join("\n")).toMatch(/PUBLIC_KEY/);
    expect(issues.join("\n")).toMatch(/PAIR/);
    expect(issues.join("\n")).toMatch(/DCA_BUDGET/);
    expect(issues.join("\n")).toMatch(/DCA_DURATION/);
  });

  it("rejects an invalid duration", () => {
    expect(issuesOf({ ...base, DCA_DURATION: "monthly" })).toEqual([
      'DCA_DURATION must be a duration like "30d", "4w" or "1d 12h"',
    ]);
  });

  it("requires Telegram token and chat id together", () => {
    expect(issuesOf({ ...base, TG_BOT_TOKEN: "token" })).toEqual([
      "TG_CHAT_ID TG_BOT_TOKEN and TG_CHAT_ID must be set together",
    ]);
  });
});
