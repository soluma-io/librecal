/**
 * Which settings a save changed, for the audit log (ADM-010). Only the names are recorded, never
 * the values: a setting may hold text an admin would not want copied into a permanent log.
 */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);

function sameValue(a: unknown, b: unknown): boolean {
  const x = a ?? null;
  const y = b ?? null;
  if (x instanceof Date || y instanceof Date) return x instanceof Date && y instanceof Date && x.getTime() === y.getTime();
  if (Array.isArray(x) || Array.isArray(y)) {
    return Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => sameValue(v, y[i]));
  }
  if (isObject(x) && isObject(y)) {
    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    return [...keys].every((k) => sameValue(x[k], y[k]));
  }
  return x === y;
}

/** The patch's keys whose value differs from the stored row's (a missing row or column is null). */
export function changedSettingKeys(stored: Record<string, unknown> | undefined, patch: Record<string, unknown>): string[] {
  return Object.keys(patch)
    .filter((key) => patch[key] !== undefined && !sameValue(stored?.[key], patch[key]))
    .toSorted();
}
