import { z } from "zod";
import { csvCell } from "@/features/routing-forms/server/csv";
import type { MemberValues } from "./schemas";
import type { AttributeView } from "./server/service";

/**
 * CSV for member attributes (TEAM-022). Columns: `email`, then one per attribute slug. A select cell
 * lists option values separated by `|`, each optionally followed by `*<weight>` (`EMEA*200|APAC`);
 * a text or number cell holds the value. Pure: the service decides what to do with the rows.
 */

export const MAX_ATTRIBUTE_CSV_ROWS = 500;
export const MAX_ATTRIBUTE_CSV_BYTES = 256 * 1024;

export type AttributeCsvRow = {
  line: number;
  email: string;
  values: MemberValues;
  /** Attribute ids whose cell was empty: the member's values for them are removed. */
  cleared: string[];
};
export type AttributeCsvError = { line: number; message: string };

const isSelect = (a: AttributeView) => a.type === "single_select" || a.type === "multi_select";

export function attributesToCsv(attributes: readonly AttributeView[], members: readonly { email: string; values: MemberValues }[]): string {
  const header = ["email", ...attributes.map((a) => a.slug)];
  const lines = members.map((m) => {
    const cells = attributes.map((a) => {
      const mine = m.values.filter((v) => v.attributeId === a.id);
      if (!isSelect(a)) return mine[0]?.value ?? "";
      return a.options
        .flatMap((o) => {
          const v = mine.find((x) => x.optionId === o.id);
          return v ? [v.weight === null ? o.value : `${o.value}*${v.weight}`] : [];
        })
        .join("|");
    });
    return [m.email, ...cells].map(csvCell).join(",");
  });
  return `${[header.map(csvCell).join(","), ...lines].join("\r\n")}\r\n`;
}

/** RFC 4180 records with the physical line each starts on; quoted cells may hold newlines. */
function records(text: string, delimiter: string): { line: number; cells: string[] }[] {
  const out: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRecord = () => {
    cells.push(cell);
    if (!(cells.length === 1 && cells[0].trim() === "")) out.push({ line: start, cells: cells.map((c) => c.trim()) });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else {
        if (ch === "\n") line++;
        cell += ch;
      }
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRecord();
      line++;
      start = line;
    } else cell += ch;
  }
  endRecord();
  return out;
}

const emailSchema = z.string().email().max(254);

export function parseAttributesCsv(text: string, attributes: readonly AttributeView[]): { rows: AttributeCsvRow[]; errors: AttributeCsvError[] } {
  const fail = (line: number, message: string) => ({ rows: [], errors: [{ line, message }] });
  if (Buffer.byteLength(text, "utf8") > MAX_ATTRIBUTE_CSV_BYTES) return fail(0, "The file is larger than 256 KB.");
  const body = text.replace(/^﻿/, "");
  const firstLine = body.split(/\r\n|\n|\r/).find((l) => l.trim() !== "") ?? "";
  const delimiter = firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";
  const [header, ...data] = records(body, delimiter);
  if (!header) return fail(1, "The file is empty. Add a header row with an email column.");

  const names = header.cells.map((c) => c.toLowerCase());
  const emailAt = names.indexOf("email");
  if (emailAt < 0) return fail(header.line, "The header needs an email column.");
  const bySlug = new Map(attributes.map((a) => [a.slug, a]));
  const unknown = header.cells.filter((c, i) => i !== emailAt && !bySlug.has(c.toLowerCase()));
  if (unknown.length) return fail(header.line, `Unknown column: ${unknown.join(", ")}.`);
  const columns = names.flatMap((n, i) => (i === emailAt ? [] : [{ at: i, attribute: bySlug.get(n) as AttributeView }]));
  if (data.length > MAX_ATTRIBUTE_CSV_ROWS) return fail(0, `Upload at most ${MAX_ATTRIBUTE_CSV_ROWS} rows at a time.`);

  const rows: AttributeCsvRow[] = [];
  const errors: AttributeCsvError[] = [];
  const seen = new Set<string>();
  for (const { line, cells } of data) {
    const email = (cells[emailAt] ?? "").toLowerCase();
    if (!emailSchema.safeParse(email).success) {
      errors.push({ line, message: "Not a valid email address." });
      continue;
    }
    if (seen.has(email)) {
      errors.push({ line, message: "This email appears twice in the file." });
      continue;
    }
    const values: MemberValues = [];
    const cleared: string[] = [];
    let problem: string | null = null;
    for (const { at, attribute } of columns) {
      const cell = cells[at] ?? "";
      if (cell === "") {
        cleared.push(attribute.id);
        continue;
      }
      if (attribute.type === "text") {
        if (cell.length > 200) problem = `${attribute.slug}: at most 200 characters.`;
        else values.push({ attributeId: attribute.id, optionId: null, value: cell, weight: null });
      } else if (attribute.type === "number") {
        if (!Number.isFinite(Number(cell))) problem = `${attribute.slug}: "${cell}" is not a number.`;
        else values.push({ attributeId: attribute.id, optionId: null, value: cell, weight: null });
      } else {
        const parts = cell.split("|").map((p) => p.trim()).filter((p) => p !== "");
        const picked = new Set<string>();
        for (const part of parts) {
          const star = part.lastIndexOf("*");
          const label = (star < 0 ? part : part.slice(0, star)).trim();
          const weightText = star < 0 ? null : part.slice(star + 1).trim();
          const option = attribute.options.find((o) => o.value.toLowerCase() === label.toLowerCase());
          const weight = weightText === null ? null : /^\d+$/.test(weightText) ? Number(weightText) : Number.NaN;
          if (!option) problem = `${attribute.slug}: unknown option "${label}".`;
          else if (weight !== null && !(weight >= 1 && weight <= 1000)) problem = `${attribute.slug}: weight must be a whole number from 1 to 1000.`;
          else if (picked.has(option.id)) problem = `${attribute.slug}: "${label}" is listed twice.`;
          else {
            picked.add(option.id);
            values.push({ attributeId: attribute.id, optionId: option.id, value: null, weight });
          }
          if (problem) break;
        }
        if (!problem && attribute.type === "single_select" && picked.size > 1) problem = `${attribute.slug}: choose only one option.`;
      }
      if (problem) break;
    }
    if (problem) {
      errors.push({ line, message: problem });
      continue;
    }
    seen.add(email);
    rows.push({ line, email, values, cleared });
  }
  return { rows, errors };
}
