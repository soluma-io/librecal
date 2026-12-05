/** A sheet's open row lives in the URL, so back, reload and a shared link reopen it. */
export const SHEET_NONE = "none";

export function pickSheetRow<T extends { uid: string }>(rows: readonly T[], param: string | undefined): { row: T | null; explicit: boolean } {
  if (param === undefined) return { row: rows[0] ?? null, explicit: false };
  return { row: rows.find((r) => r.uid === param) ?? null, explicit: true };
}

export function hrefWith(path: string, current: Record<string, string>, changes: Record<string, string | null>): string {
  const params = new URLSearchParams(current);
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) params.delete(k);
    else params.set(k, v);
  }
  const q = params.toString();
  return q ? `${path}?${q}` : path;
}
