/**
 * Formats a number for humans: thousands separators, at most `maxDecimals` decimals,
 * trailing zeros removed. Tiny non-zero values get up to 8 decimals so they never render as `0`.
 */
export function formatNumber(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return "0";

  let decimals = Math.max(0, Math.floor(maxDecimals));
  const magnitude = Math.abs(value);
  if (magnitude > 0 && magnitude < 10 ** -decimals) {
    decimals = Math.max(decimals, Math.min(8, Math.ceil(-Math.log10(magnitude)) + 2));
  }

  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}

/** Formats a percentage with sign, e.g. `+4.21%`. */
export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "0%";
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatNumber(value, 2)}%`;
}

/** Formats a signed amount, e.g. `+12.5` / `-3`. */
export function formatSigned(value: number, maxDecimals = 2): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatNumber(value, maxDecimals)}`;
}

/** Escapes text for Telegram's HTML parse mode. */
export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** Returns the error message of an unknown thrown value. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** Local date as `YYYY-MM-DD`. */
export function formatDate(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Local date and time as `YYYY-MM-DD HH:mm`. */
export function formatDateTime(timestamp: number): string {
  const d = new Date(timestamp);
  return `${formatDate(timestamp)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
