import ccxt from "ccxt";
import { z } from "zod";
import { LOG_LEVELS, type LogLevel } from "./logger.js";
import { parseDuration } from "./utils/duration.js";

export type OrderType = "market" | "limit";

export interface ExchangeConfig {
  readonly id: string;
  readonly apiKey: string;
  readonly secret: string;
  /** Passphrase required by some exchanges (e.g. KuCoin, OKX). */
  readonly password: string | undefined;
  readonly sandbox: boolean;
}

export interface OrderSizeConfig {
  /** Fixed amount of quote currency to spend per order (e.g. 10 USDT). */
  readonly quoteAmount: number | undefined;
  /** Fixed amount of base currency to buy per order (e.g. 0.0001 BTC). Takes precedence over `quoteAmount`. */
  readonly baseAmount: number | undefined;
}

export interface DcaConfig {
  readonly pair: string;
  readonly budget: number;
  readonly durationMs: number;
  readonly orderType: OrderType;
  readonly orderSize: OrderSizeConfig;
}

export interface TelegramConfig {
  readonly botToken: string;
  readonly chatId: string;
}

export interface DisplayConfig {
  readonly baseDecimals: number;
  readonly quoteDecimals: number;
}

export interface AppConfig {
  readonly exchange: ExchangeConfig;
  readonly dca: DcaConfig;
  /** `undefined` disables Telegram. */
  readonly telegram: TelegramConfig | undefined;
  readonly display: DisplayConfig;
  readonly dataDir: string;
  readonly logLevel: LogLevel;
}

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optional = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToUndefined, schema.optional());
const required = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToUndefined, schema);

const positiveNumber = z.coerce.number({ error: "must be a number" }).positive({ error: "must be greater than 0" });
const decimals = z.coerce.number().int().min(0).max(18);

const envSchema = z
  .object({
    EXCHANGE_ID: required(
      z.string().refine((id) => ccxt.exchanges.includes(id), {
        error: "is not a CCXT exchange id (see https://github.com/ccxt/ccxt#supported-cryptocurrency-exchanges)",
      }),
    ),
    PUBLIC_KEY: required(z.string()),
    PRIVATE_KEY: required(z.string()),
    API_PASSWORD: optional(z.string()),
    SANDBOX: optional(z.stringbool()).default(false),

    PAIR: required(z.string().regex(/^[A-Z0-9]+\/[A-Z0-9]+(:[A-Z0-9]+)?$/i, "must look like BASE/QUOTE, e.g. BTC/EUR")),
    DCA_BUDGET: required(positiveNumber),
    DCA_DURATION: optional(z.string()),
    DCA_DURATION_IN_MS: optional(positiveNumber),
    ORDER_TYPE: optional(z.enum(["market", "limit"])).default("market"),
    MIN_QUOTE_AMOUNT: optional(positiveNumber),
    MIN_BASE_AMOUNT: optional(positiveNumber),

    TG_BOT_TOKEN: optional(z.string()),
    TG_CHAT_ID: optional(z.string()),

    BASE_CURRENCY_PRECISION: optional(decimals).default(8),
    QUOTE_CURRENCY_PRECISION: optional(decimals).default(2),

    DATA_DIR: optional(z.string()).default("./data"),
    LOG_LEVEL: optional(z.enum(LOG_LEVELS)).default("info"),
  })
  .superRefine(
    (env, ctx) => {
      if (typeof env.DCA_DURATION === "string" && parseDuration(env.DCA_DURATION) === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["DCA_DURATION"],
          message: 'must be a duration like "30d", "4w" or "1d 12h"',
        });
      }
      if (env.DCA_DURATION === undefined && env.DCA_DURATION_IN_MS === undefined) {
        ctx.addIssue({ code: "custom", path: ["DCA_DURATION"], message: "is required (e.g. DCA_DURATION=30d)" });
      }
      if ((env.TG_BOT_TOKEN === undefined) !== (env.TG_CHAT_ID === undefined)) {
        ctx.addIssue({
          code: "custom",
          path: [env.TG_BOT_TOKEN === undefined ? "TG_BOT_TOKEN" : "TG_CHAT_ID"],
          message: "TG_BOT_TOKEN and TG_CHAT_ID must be set together",
        });
      }
    },
    // Run even if other fields failed, so users see every problem at once. Only optional
    // string fields are inspected here, which are safe to read on a partially invalid object.
    { when: () => true },
  );

export class ConfigError extends Error {
  constructor(public readonly issues: readonly string[]) {
    super(`Invalid configuration:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
    this.name = "ConfigError";
  }
}

/** Validates environment variables and maps them to a typed, immutable config. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => {
        const key = issue.path.join(".");
        const missing = issue.code === "invalid_type" && emptyToUndefined(env[key]) === undefined;
        return `${key} ${missing ? "is required" : issue.message}`;
      }),
    );
  }
  const e = result.data;

  // DCA_DURATION wins over the legacy DCA_DURATION_IN_MS; superRefine guarantees one of them is valid.
  const durationMs = e.DCA_DURATION !== undefined ? parseDuration(e.DCA_DURATION) : e.DCA_DURATION_IN_MS;

  return Object.freeze({
    exchange: {
      id: e.EXCHANGE_ID,
      apiKey: e.PUBLIC_KEY,
      secret: e.PRIVATE_KEY,
      password: e.API_PASSWORD,
      sandbox: e.SANDBOX,
    },
    dca: {
      pair: e.PAIR.toUpperCase(),
      budget: e.DCA_BUDGET,
      durationMs: durationMs ?? 0,
      orderType: e.ORDER_TYPE,
      orderSize: { quoteAmount: e.MIN_QUOTE_AMOUNT, baseAmount: e.MIN_BASE_AMOUNT },
    },
    telegram:
      e.TG_BOT_TOKEN !== undefined && e.TG_CHAT_ID !== undefined
        ? { botToken: e.TG_BOT_TOKEN, chatId: e.TG_CHAT_ID }
        : undefined,
    display: { baseDecimals: e.BASE_CURRENCY_PRECISION, quoteDecimals: e.QUOTE_CURRENCY_PRECISION },
    dataDir: e.DATA_DIR,
    logLevel: e.LOG_LEVEL,
  });
}
