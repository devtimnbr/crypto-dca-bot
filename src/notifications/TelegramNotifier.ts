import { Telegraf } from "telegraf";
import type { TelegramConfig } from "../config.js";
import type { Logger } from "../logger.js";
import { errorMessage } from "../utils/format.js";
import { sleep } from "../utils/sleep.js";
import type { Commands, Notifier } from "./Notifier.js";

const MAX_ATTEMPTS = 5;
const BASE_RETRY_MS = 2_000;
const MAX_RETRY_MS = 30_000;
/** Telegram rejects messages longer than 4096 characters. */
const MAX_MESSAGE_LENGTH = 4_000;

interface TelegramApiError {
  response?: { error_code?: number; parameters?: { retry_after?: number } };
}

function retryAfterMs(error: unknown): number | undefined {
  const response = (error as TelegramApiError).response;
  if (response?.error_code !== 429) return undefined;
  return (response.parameters?.retry_after ?? 30) * 1_000;
}

export class TelegramNotifier implements Notifier {
  private readonly bot: Telegraf;
  private readonly abort = new AbortController();

  constructor(
    private readonly config: TelegramConfig,
    private readonly logger: Logger,
  ) {
    this.bot = new Telegraf(config.botToken);
  }

  async start(commands: Commands): Promise<void> {
    // Only the configured chat may talk to the bot — everyone else is ignored silently.
    this.bot.use(async (ctx, next) => {
      if (String(ctx.chat?.id) === this.config.chatId) {
        await next();
      } else {
        this.logger.warn("Ignoring Telegram update from unauthorized chat", { chatId: ctx.chat?.id });
      }
    });

    for (const [name, command] of Object.entries(commands)) {
      this.bot.command(name, async (ctx) => {
        try {
          await ctx.reply(await command.run(), { parse_mode: "HTML" });
        } catch (error) {
          this.logger.error(`Telegram command /${name} failed`, { error });
          await ctx.reply(`❌ /${name} failed: ${errorMessage(error)}`).catch(() => undefined);
        }
      });
    }

    this.bot.catch((error) => {
      this.logger.error("Telegram handler error", { error });
    });

    await this.bot.telegram.setMyCommands(
      Object.entries(commands).map(([command, { description }]) => ({ command, description })),
    );

    // launch() resolves only when polling stops, so don't await it.
    void this.bot.launch({ dropPendingUpdates: true }).catch((error: unknown) => {
      this.logger.error("Telegram polling stopped", { error });
    });
    this.logger.info("Telegram notifications enabled");
  }

  async notify(html: string): Promise<void> {
    const text = html.length > MAX_MESSAGE_LENGTH ? `${html.slice(0, MAX_MESSAGE_LENGTH)}…` : html;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !this.abort.signal.aborted; attempt++) {
      try {
        await this.bot.telegram.sendMessage(this.config.chatId, text, { parse_mode: "HTML" });
        return;
      } catch (error) {
        if (attempt === MAX_ATTEMPTS) {
          this.logger.error("Giving up sending Telegram message", { attempts: attempt, error });
          return;
        }
        const delay =
          retryAfterMs(error) ?? Math.min(BASE_RETRY_MS * 2 ** (attempt - 1) + Math.random() * 1_000, MAX_RETRY_MS);
        this.logger.warn("Telegram message failed, retrying", { attempt, retryInMs: Math.round(delay), error });
        await sleep(delay, this.abort.signal);
      }
    }
  }

  stop(): void {
    this.abort.abort();
    try {
      this.bot.stop("shutdown");
    } catch {
      // bot was never launched
    }
  }
}
