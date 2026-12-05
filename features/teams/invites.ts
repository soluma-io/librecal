import { z } from "zod";
import { TEAM_ROLES, type TeamRole } from "./roles";

/** TEAM-019: reads a CSV of people to invite. Pure; the server decides what to do with the rows. */

export const MAX_CSV_ROWS = 100;
export const MAX_CSV_BYTES = 64 * 1024;

export type InviteCsvRow = { line: number; email: string; role: TeamRole };
export type InviteCsvError = { line: number; message: string };

const emailSchema = z.string().email().max(254);

/** Splits one line on `delimiter`, honouring double quotes (`""` is a literal quote). */
function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      cells.push(cell);
      cell = "";
    } else cell += ch;
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

/** Line numbers are 1-based and count the header; line 0 marks an error about the whole file. */
export function parseInviteCsv(text: string): { rows: InviteCsvRow[]; errors: InviteCsvError[] } {
  if (Buffer.byteLength(text, "utf8") > MAX_CSV_BYTES) return { rows: [], errors: [{ line: 0, message: "The file is larger than 64 KB." }] };
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  const headerIndex = lines.findIndex((l) => l.trim() !== "");
  if (headerIndex < 0) return { rows: [], errors: [{ line: 1, message: "The file is empty. Add a header row with an email column." }] };
  const header = lines[headerIndex];
  const delimiter = header.split(";").length > header.split(",").length ? ";" : ",";
  const names = splitLine(header, delimiter).map((c) => c.toLowerCase());
  const emailAt = names.indexOf("email");
  const roleAt = names.indexOf("role");
  if (emailAt < 0) return { rows: [], errors: [{ line: headerIndex + 1, message: "The header needs an email column." }] };

  const data = lines.slice(headerIndex + 1).flatMap((text, i) => (text.trim() === "" ? [] : [{ line: headerIndex + 2 + i, text }]));
  if (data.length > MAX_CSV_ROWS) return { rows: [], errors: [{ line: 0, message: `Upload at most ${MAX_CSV_ROWS} rows at a time.` }] };

  const rows: InviteCsvRow[] = [];
  const errors: InviteCsvError[] = [];
  const seen = new Set<string>();
  for (const { line, text } of data) {
    const cells = splitLine(text, delimiter);
    const email = (cells[emailAt] ?? "").toLowerCase();
    if (!emailSchema.safeParse(email).success) {
      errors.push({ line, message: "Not a valid email address." });
      continue;
    }
    const roleText = roleAt >= 0 ? (cells[roleAt] ?? "").toLowerCase() : "";
    const role = roleText === "" ? "member" : (TEAM_ROLES as readonly string[]).includes(roleText) ? (roleText as TeamRole) : null;
    if (!role) {
      errors.push({ line, message: "Unknown role. Use owner, admin or member." });
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    rows.push({ line, email, role });
  }
  return { rows, errors };
}
