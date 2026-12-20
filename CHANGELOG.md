# Changelog

## 3.0.0

Complete rewrite with strict TypeScript, a testable architecture and a test suite. Existing `.env` files and databases keep working.

### Added

- `DCA_DURATION` with human-readable values (`30d`, `4w`, `1d12h`). `DCA_DURATION_IN_MS` is still supported.
- `API_PASSWORD` for exchanges that require a passphrase (KuCoin, OKX, …).
- `DATA_DIR` and `LOG_LEVEL` settings.
- Exchange order id and fill status are stored with every order (automatic schema migration).
- `/status` shows uptime, next and last order.
- Notifications for rejected API keys and other persistent errors (once per incident) and when the bot recovers.
- Graceful shutdown on `SIGINT`/`SIGTERM`.
- CI workflow (typecheck, lint, format, tests on Node 22 and 24).

### Changed

- **Requires Node.js 22.13+** (uses the built-in `node:sqlite`; no native modules anymore). The Docker image uses Node 24.
- **Telegram commands only answer the configured `TG_CHAT_ID`.** Previously anyone who found the bot could query your balance.
- **Average price is now volume-weighted** (total cost ÷ total amount). v2 used the plain average of prices, which was wrong for varying order sizes — your displayed average will change.
- P&L in `/stats` now refers to the coins the bot bought (current value vs. total invested).
- Statistics and the schedule are scoped to the configured `PAIR`. Switching pairs starts a fresh schedule.
- Market orders use the ask price as reference (v2 used the bid).
- Market order fills are read back from the exchange when the create response lacks them; estimated values are flagged.
- An order is persisted immediately after it is placed. If saving fails, the schedule is kept in memory so the bot cannot buy twice.
- All Telegram messages use HTML with proper escaping.
- Unexpected fatal errors now terminate the process (exit code 1) instead of being swallowed — rely on your restart policy.
- Config errors list every invalid variable at once.
- CCXT 4, Telegraf 4.16, zod 4.

### Removed

- The fake Docker `HEALTHCHECK` (it always reported healthy).
- Unused `STATE_DIR` variable, `docker-build.sh` and stray test scripts.

## 2.0.0

Modular rewrite with SQLite order history and Telegram statistics commands.
