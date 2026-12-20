# Crypto DCA Bot

[![CI](https://github.com/devtimnbr/crypto-dca-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/devtimnbr/crypto-dca-bot/actions/workflows/ci.yml)
[![Docker](https://github.com/devtimnbr/crypto-dca-bot/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/devtimnbr/crypto-dca-bot/pkgs/container/crypto-dca-bot)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A small, self-hosted bot that **dollar-cost averages** into any crypto asset on any of the 100+ exchanges supported by [CCXT](https://github.com/ccxt/ccxt). It records every purchase in a local SQLite database and can report to you via Telegram.

> **Disclaimer:** This software is provided for educational purposes and is not financial advice. It trades with real money using your API keys. Use at your own risk — the authors are not responsible for any losses.

## Features

- **Any exchange, any pair** CCXT supports — Kraken, Binance, Coinbase, Bitvavo, KuCoin, OKX, MEXC, …
- **Even budget pacing:** spends a budget over a duration with orders as small as the exchange allows (or a size you choose), instead of one big buy per month.
- **Restart-safe:** the schedule is stored in SQLite, so restarts and container updates never cause duplicate buys.
- **Telegram** notifications and commands (`/stats`, `/balance`, `/recent`, …), restricted to your chat.
- **No exchange DCA fees,** no vendor lock-in, any asset.
- Tiny footprint: Node.js built-in SQLite, three runtime dependencies, multi-arch Docker image (amd64/arm64 — runs on a Raspberry Pi).

## How it works

You configure a **budget** and a **duration**, e.g. `300 EUR` over `30d`. The bot buys a small amount, then waits exactly as long as that purchase's share of the budget allows:

```
wait = order cost / budget × duration
     = 10 EUR / 300 EUR × 30 days = 1 day
```

So with 10 EUR orders you get one purchase per day; with the exchange minimum (say 5 EUR) one every 12 hours. The pace stays the same after the duration ends — the bot simply keeps buying at that rate until it runs out of funds. Top up your quote balance on the exchange and it continues automatically.

## Quick start (Docker)

1. Create an API key on your exchange with **trade** permission (no withdrawal permission needed — don't grant it).
2. Create a `.env` file from [`.env.example`](.env.example) and fill in at least `EXCHANGE_ID`, `PUBLIC_KEY`, `PRIVATE_KEY`, `PAIR`, `DCA_BUDGET` and `DCA_DURATION`.
3. Download [`docker-compose.yml`](docker-compose.yml) next to it and start the bot:

```bash
docker compose up -d
docker compose logs -f
```

Or without Compose:

```bash
docker run -d --name crypto-dca-bot --restart unless-stopped \
  --env-file .env -v dca-bot-data:/app/data \
  ghcr.io/devtimnbr/crypto-dca-bot:latest
```

Try it first with `SANDBOX=true` if your exchange offers a testnet.

## Run from source

Requires Node.js **22.13 or newer** (24 recommended).

```bash
git clone https://github.com/devtimnbr/crypto-dca-bot.git
cd crypto-dca-bot
npm ci
cp .env.example .env   # then edit it
npm run build
npm start
```

For long-running use, run it under a process manager such as systemd or pm2 — the bot exits on fatal errors and relies on being restarted.

## Configuration

All settings are environment variables (a `.env` file in the working directory is loaded automatically). Invalid settings are reported all at once on startup.

| Variable                   | Required | Default  | Description                                                                                                  |
| -------------------------- | :------: | -------- | ------------------------------------------------------------------------------------------------------------ |
| `EXCHANGE_ID`              |    ✅    |          | CCXT exchange id, e.g. `kraken`, `binance`, `bitvavo`                                                        |
| `PUBLIC_KEY`               |    ✅    |          | API key                                                                                                      |
| `PRIVATE_KEY`              |    ✅    |          | API secret                                                                                                   |
| `API_PASSWORD`             |          |          | API passphrase (KuCoin, OKX, …)                                                                              |
| `SANDBOX`                  |          | `false`  | Use the exchange testnet; uses a separate database file                                                      |
| `PAIR`                     |    ✅    |          | Market to buy, e.g. `BTC/EUR`                                                                                |
| `DCA_BUDGET`               |    ✅    |          | Amount of quote currency to spend per duration                                                               |
| `DCA_DURATION`             |    ✅    |          | Duration like `30d`, `4w`, `1d12h` (units `ms s m h d w`). The legacy `DCA_DURATION_IN_MS` is still accepted |
| `ORDER_TYPE`               |          | `market` | `market`, or `limit` (placed at the current bid; may not fill)                                               |
| `MIN_QUOTE_AMOUNT`         |          |          | Spend this much quote currency per order (e.g. `10`)                                                         |
| `MIN_BASE_AMOUNT`          |          |          | Buy this much base currency per order (e.g. `0.0001`); wins over `MIN_QUOTE_AMOUNT`                          |
| `TG_BOT_TOKEN`             |          |          | Telegram bot token from [@BotFather](https://t.me/BotFather)                                                 |
| `TG_CHAT_ID`               |          |          | Your Telegram chat id; the bot only talks to this chat                                                       |
| `BASE_CURRENCY_PRECISION`  |          | `8`      | Decimals shown for the base currency in messages                                                             |
| `QUOTE_CURRENCY_PRECISION` |          | `2`      | Decimals shown for the quote currency in messages                                                            |
| `DATA_DIR`                 |          | `./data` | Directory for the SQLite database (`/app/data` in Docker)                                                    |
| `LOG_LEVEL`                |          | `info`   | `debug`, `info`, `warn` or `error`                                                                           |

**Order size.** Without `MIN_QUOTE_AMOUNT`/`MIN_BASE_AMOUNT` the bot uses the smallest order the exchange accepts. Some exchanges don't publish their minimums through the API — set one of the two variables then. A configured quote amount below the exchange minimum is raised to that minimum; the schedule adapts automatically.

## Telegram

Set `TG_BOT_TOKEN` and `TG_CHAT_ID` to get a message on startup, after every purchase (amount, price, balance, next order, how long your funds last) and when something needs your attention (insufficient funds, rejected API key) — once per incident, plus a note when it's resolved.

| Command    | Description                                |
| ---------- | ------------------------------------------ |
| `/status`  | Bot state, uptime, next and last order     |
| `/balance` | Current exchange balance                   |
| `/stats`   | Totals, average price, market data and P&L |
| `/recent`  | Last 10 orders                             |
| `/daily`   | Purchases per day, last 7 days             |
| `/monthly` | Purchases per month, last 6 months         |

Messages from any other chat are ignored.

## Data

Every order is stored in `DATA_DIR/bot.db` (`bot_sandbox.db` in sandbox mode) — timestamp, amount, price, cost, exchange order id and status. It's a regular SQLite file you can query or back up:

```bash
sqlite3 data/bot.db "SELECT datetime(timestamp/1000,'unixepoch'), amount, price, cost FROM orders ORDER BY timestamp DESC LIMIT 10"
```

The schema is migrated automatically on startup.

### Upgrading from v2

Your existing `.env` and database keep working — see the [changelog](CHANGELOG.md#300) for the behavior changes. With Docker Compose, keep the volume name `dca-bot-data` and just pull the new image.

## Development

```bash
npm ci
npm test            # vitest
npm run check       # typecheck + lint + format check + tests
npm run build
```

```
src/
├── main.ts              composition root, signal handling
├── config.ts            env validation (zod) → typed config
├── bot/                 DCA loop, error policy, Telegram commands
├── domain/              pure logic: order sizing, schedule, statistics
├── exchange/            ExchangeClient interface + CCXT adapter
├── notifications/       Notifier interface, Telegram adapter, message templates
├── persistence/         SQLite (node:sqlite), migrations, order repository
└── utils/
```

The bot core only depends on the `ExchangeClient`, `Notifier` and `OrderRepository` abstractions, so it's tested end-to-end against a fake exchange and an in-memory database. Contributions are welcome — please run `npm run check` before opening a pull request.

## License

[MIT](LICENSE)
