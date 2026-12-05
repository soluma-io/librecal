import { csvCell } from "@/features/routing-forms/server/csv";

/** CSV for insights downloads (INS-004): RFC 4180 with the routing export's formula neutralization. */
export function toCsv(rows: Record<string, string | number | null>[]): string {
  if (rows.length === 0) return "";
  const columns = Object.keys(rows[0]);
  const lines = rows.map((row) => columns.map((c) => csvCell(row[c] ?? "")).join(","));
  return `${[columns.map(csvCell).join(","), ...lines].join("\r\n")}\r\n`;
}
