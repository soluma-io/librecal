import { NAMESPACES, type Locale, type Namespace } from "./config";
import { MESSAGES, SOURCE } from "./messages";

export type ServerTextTable = { exact: Record<string, string>; patterns: { source: string; target: string }[] };

const EMPTY: ServerTextTable = { exact: {}, patterns: [] };
const ARG = /\{[A-Za-z_]\w*\}/;
const tables = new Map<string, ServerTextTable>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collect(en: unknown, target: unknown, table: ServerTextTable): void {
  if (typeof en === "string") {
    const translated = typeof target === "string" ? target : en;
    if (ARG.test(en)) table.patterns.push({ source: en, target: translated });
    else table.exact[en] = translated;
    return;
  }
  if (!isRecord(en)) return;
  for (const [key, value] of Object.entries(en)) collect(value, isRecord(target) ? target[key] : undefined, table);
}

/** English text to target text for the picked namespaces: each namespace's `server` subtree. Empty for English. */
export function serverTextTable(locale: Locale, namespaces: readonly Namespace[]): ServerTextTable {
  if (locale === "en") return EMPTY;
  const cacheKey = `${locale}|${namespaces.join(",")}`;
  const cached = tables.get(cacheKey);
  if (cached) return cached;
  const table: ServerTextTable = { exact: {}, patterns: [] };
  for (const ns of namespaces) {
    const en = SOURCE.en[ns] as { server?: unknown };
    const translated = MESSAGES[locale][ns] as { server?: unknown };
    collect(en.server, translated.server, table);
  }
  tables.set(cacheKey, table);
  return table;
}

type Compiled = { regex: RegExp; names: string[]; target: string };
const compiled = new WeakMap<object, Compiled>();

function compile(pattern: { source: string; target: string }): Compiled {
  const hit = compiled.get(pattern);
  if (hit) return hit;
  const names: string[] = [];
  const body = pattern.source
    .split(/(\{[A-Za-z_]\w*\})/)
    .map((part) => {
      const arg = /^\{([A-Za-z_]\w*)\}$/.exec(part);
      if (arg) {
        names.push(arg[1]);
        return "(.+?)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  const value = { regex: new RegExp(`^${body}$`, "s"), names, target: pattern.target };
  compiled.set(pattern, value);
  return value;
}

/** Exact match first, then patterns (captured values re-inserted), else the text unchanged. */
export function applyServerText(table: ServerTextTable, text: string): string {
  const exact = table.exact[text];
  if (exact !== undefined) return exact;
  for (const pattern of table.patterns) {
    const { regex, names, target } = compile(pattern);
    const match = regex.exec(text);
    if (!match) continue;
    const values = new Map(names.map((name, i) => [name, match[i + 1]]));
    return target.replace(/\{([A-Za-z_]\w*)\}/g, (whole, name: string) => values.get(name) ?? whole);
  }
  return text;
}

export function translateServerText(text: string, locale: Locale): string {
  return applyServerText(serverTextTable(locale, NAMESPACES), text);
}

/** True when `text` is an exact entry or matches a pattern of the table (used by the catalog checks). */
export function hasServerText(table: ServerTextTable, text: string): boolean {
  if (text in table.exact) return true;
  return table.patterns.some((pattern) => compile(pattern).regex.test(text));
}
