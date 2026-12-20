#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { createCommands } from "./bot/commands.js";
import { DcaBot } from "./bot/DcaBot.js";
import { ConfigError, loadConfig } from "./config.js";
import { CcxtExchangeClient } from "./exchange/CcxtExchangeClient.js";
import { createLogger } from "./logger.js";
import { startupMessage } from "./notifications/messages.js";
import { NoopNotifier, type Notifier } from "./notifications/Notifier.js";
import { TelegramNotifier } from "./notifications/TelegramNotifier.js";
import { databaseFile, openDatabase } from "./persistence/database.js";
import { OrderRepository } from "./persistence/OrderRepository.js";

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string };
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

async function main(): Promise<void> {
  if (existsSync(".env")) process.loadEnvFile(".env");

  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const version = readVersion();
  logger.info(`Crypto DCA Bot v${version}`, {
    exchange: config.exchange.id,
    pair: config.dca.pair,
    sandbox: config.exchange.sandbox,
  });

  const dbFile = databaseFile(config.dataDir, config.exchange.sandbox);
  const db = openDatabase(dbFile);
  logger.info("Database ready", { file: dbFile });

  const orders = new OrderRepository(db);
  const exchange = new CcxtExchangeClient(config.exchange, logger);
  const notifier: Notifier = config.telegram ? new TelegramNotifier(config.telegram, logger) : new NoopNotifier();
  if (!config.telegram) logger.info("Telegram not configured — notifications disabled");

  const bot = new DcaBot({ dca: config.dca, display: config.display, exchange, orders, notifier, logger });

  const shutdown = new AbortController();
  const onSignal = (signal: NodeJS.Signals): void => {
    logger.info(`Received ${signal}, shutting down`);
    shutdown.abort();
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    const market = await bot.connect(shutdown.signal);
    if (market) {
      const ctx = { market, display: config.display };
      await notifier
        .start(createCommands({ market, display: config.display, bot, exchange, orders }))
        .catch((error: unknown) => {
          logger.error("Telegram could not be started — continuing without commands", { error });
        });
      await notifier.notify(
        startupMessage(ctx, { exchangeId: exchange.id, sandbox: config.exchange.sandbox, dca: config.dca, version }),
      );
      await bot.run(shutdown.signal);
    }
  } finally {
    notifier.stop();
    db.close();
    logger.info("Stopped");
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else {
    console.error("Fatal error:", error);
  }
  process.exitCode = 1;
});
