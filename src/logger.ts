export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface Logger {
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

const SEVERITY: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function serialize(context: Record<string, unknown>): string {
  return JSON.stringify(context, (_key, value: unknown) =>
    value instanceof Error ? { name: value.name, message: value.message } : value,
  );
}

/** Minimal leveled logger writing single-line entries to stdout/stderr. */
export function createLogger(level: LogLevel = "info"): Logger {
  const threshold = SEVERITY[level];

  const write = (entryLevel: LogLevel, message: string, context?: Record<string, unknown>): void => {
    if (SEVERITY[entryLevel] < threshold) return;
    const line = `${new Date().toISOString()} ${entryLevel.toUpperCase().padEnd(5)} ${message}`;
    const output = context && Object.keys(context).length > 0 ? `${line} ${serialize(context)}` : line;
    if (entryLevel === "error" || entryLevel === "warn") {
      console.error(output);
    } else {
      console.log(output);
    }
  };

  return {
    debug: (message, context) => {
      write("debug", message, context);
    },
    info: (message, context) => {
      write("info", message, context);
    },
    warn: (message, context) => {
      write("warn", message, context);
    },
    error: (message, context) => {
      write("error", message, context);
    },
  };
}

export const silentLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
