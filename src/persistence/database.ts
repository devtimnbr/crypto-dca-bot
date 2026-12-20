import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

type Migration = (db: DatabaseSync) => void;

/**
 * Ordered schema migrations. The array index + 1 is stored in `PRAGMA user_version`.
 * Never edit an existing entry — append a new one.
 */
const MIGRATIONS: readonly Migration[] = [
  // 1 — schema used by v2.x (CREATE IF NOT EXISTS keeps existing databases intact)
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp INTEGER NOT NULL,
        symbol TEXT NOT NULL,
        base TEXT NOT NULL,
        quote TEXT NOT NULL,
        order_type TEXT NOT NULL,
        amount REAL NOT NULL,
        price REAL NOT NULL,
        cost REAL NOT NULL,
        base_total REAL NOT NULL,
        quote_total REAL NOT NULL,
        next_order_in_ms INTEGER NOT NULL
      )
    `);
  },
  // 2 — exchange order id, fill status, lookup index
  (db) => {
    db.exec(`
      ALTER TABLE orders ADD COLUMN exchange_order_id TEXT;
      ALTER TABLE orders ADD COLUMN status TEXT NOT NULL DEFAULT 'filled';
      CREATE INDEX IF NOT EXISTS idx_orders_symbol_timestamp ON orders (symbol, timestamp);
    `);
  },
];

export const SCHEMA_VERSION = MIGRATIONS.length;

function userVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get();
  return typeof row?.user_version === "number" ? row.user_version : 0;
}

export function migrate(db: DatabaseSync): void {
  const current = userVersion(db);
  if (current > MIGRATIONS.length) {
    throw new Error(
      `Database schema version ${current} is newer than this bot supports (${MIGRATIONS.length}). Please upgrade the bot.`,
    );
  }

  MIGRATIONS.slice(current).forEach((migration, offset) => {
    const version = current + offset + 1;
    db.exec("BEGIN");
    try {
      migration(db);
      db.exec(`PRAGMA user_version = ${version}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw new Error(`Database migration ${version} failed`, { cause: error });
    }
  });
}

/** Opens (and creates/migrates) the SQLite database. Use `":memory:"` for tests. */
export function openDatabase(file: string): DatabaseSync {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

/** Keeps sandbox and live trades in separate files (same names as v2.x). */
export function databaseFile(dataDir: string, sandbox: boolean): string {
  return path.join(dataDir, sandbox ? "bot_sandbox.db" : "bot.db");
}
