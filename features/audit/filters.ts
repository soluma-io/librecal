import { addDays, parseDate, wallToUtc } from "@/lib/availability/tz";
import { type AuditAction, type AuditCategory, isAuditAction, isAuditCategory } from "./actions";

/**
 * The audit viewer's filters (ADM-010), as they sit in the address: `action` is an exact action or
 * a category written `auth.*`; `actor` a person's id; `targetType`/`targetId` what it was done to;
 * `from`/`to` local dates (yyyy-MM-dd, both inclusive) in the viewer's time zone; `q` text in the
 * actor or target label; `cursor` the page after a "Load more". Pure: shared by the page and tests.
 */
export type AuditFilter = {
  action?: AuditAction;
  category?: AuditCategory;
  actor?: string;
  targetType?: string;
  targetId?: string;
  from?: string;
  to?: string;
  q?: string;
  cursor?: string;
};

type Params = Record<string, string | string[] | undefined>;

const ID_MAX = 100;
const TEXT_MAX = 100;

const one = (v: string | string[] | undefined): string | undefined => (typeof v === "string" ? v.trim() || undefined : undefined);
const short = (v: string | undefined, max: number) => (v && v.length <= max ? v : undefined);

function validDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    parseDate(value);
    return value;
  } catch {
    return undefined;
  }
}

function actionPart(value: string | undefined): Pick<AuditFilter, "action" | "category"> {
  if (!value) return {};
  if (value.endsWith(".*")) {
    const category = value.slice(0, -2);
    return isAuditCategory(category) ? { category } : {};
  }
  return isAuditAction(value) ? { action: value } : {};
}

export function parseAuditFilter(params: Params): AuditFilter {
  let from = validDate(one(params.from));
  let to = validDate(one(params.to));
  if (from && to && from > to) [from, to] = [to, from];
  const filter: AuditFilter = {
    ...actionPart(one(params.action)),
    actor: short(one(params.actor), ID_MAX),
    targetType: short(one(params.targetType), ID_MAX),
    targetId: short(one(params.targetId), ID_MAX),
    from,
    to,
    q: short(one(params.q), TEXT_MAX),
    cursor: short(one(params.cursor), 200),
  };
  return Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined)) as AuditFilter;
}

/** The filter's address: `keep` (e.g. the tab) first, then the filter's own values. */
export function auditFilterHref(path: string, filter: AuditFilter, keep: Record<string, string> = {}): string {
  const entries: [string, string | undefined][] = [
    ...Object.entries(keep),
    ["action", filter.category ? `${filter.category}.*` : filter.action],
    ["actor", filter.actor],
    ["targetType", filter.targetType],
    ["targetId", filter.targetId],
    ["from", filter.from],
    ["to", filter.to],
    ["q", filter.q],
    ["cursor", filter.cursor],
  ];
  // `*` reads better than %2A, and URLSearchParams would encode it.
  const query = entries
    .filter((e): e is [string, string] => Boolean(e[1]))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%2A/g, "*")}`)
    .join("&");
  return query ? `${path}?${query}` : path;
}

/** `from` at the start of its day and the day after `to` (exclusive), in `timeZone`. */
export function dayBounds({ from, to }: Pick<AuditFilter, "from" | "to">, timeZone: string): { fromAt?: Date; toAt?: Date } {
  return {
    ...(from && { fromAt: new Date(wallToUtc(parseDate(from), 0, timeZone)) }),
    ...(to && { toAt: new Date(wallToUtc(addDays(parseDate(to), 1), 0, timeZone)) }),
  };
}

/** Keyset position: the row's exact database time (microseconds, as text) and its id. */
export type AuditCursor = { at: string; id: string };

const CURSOR_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

export const encodeCursor = (c: AuditCursor): string => Buffer.from(`${c.at}~${c.id}`).toString("base64url");

export function decodeCursor(value: string | undefined): AuditCursor | null {
  if (!value) return null;
  const [at, id, ...rest] = Buffer.from(value, "base64url").toString("utf8").split("~");
  if (rest.length || !at || !id || !CURSOR_AT.test(at) || !/^[\w-]{1,100}$/.test(id)) return null;
  return { at, id };
}

