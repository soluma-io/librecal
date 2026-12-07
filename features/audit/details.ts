const MAX = 200;

const value = (v: unknown): string =>
  Array.isArray(v) && v.every((x) => typeof x === "string") ? v.join("+") : typeof v === "string" ? v : JSON.stringify(v) ?? "";

/** An event's `data` for the viewer's Details column: `key=value, …`, machine words as stored (never secrets). */
export function detailText(data: Record<string, unknown>): string {
  const text = Object.entries(data).map(([k, v]) => `${k}=${value(v)}`).join(", ");
  return text.length > MAX ? `${text.slice(0, MAX - 1)}…` : text;
}
