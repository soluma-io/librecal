import "server-only";
import type { Database } from "@/db/client";
import { viewerPrefs } from "@/features/apps/components/viewer-time";
import type { FormatPrefs } from "@/lib/format";
import { type BlocklistRow, listBlocklist } from "./service";

/**
 * What the blocklist section (ADM-015) needs, read from the hosting page's query: `bq` searches,
 * `blocklist=add` opens the Add panel. The names are the section's own, so it can sit in any page
 * next to other sections.
 */

export const BLOCKLIST_SEARCH_PARAM = "bq";
export const BLOCKLIST_SHEET_PARAM = "blocklist";

export type BlocklistSectionData = { rows: BlocklistRow[]; total: number; query: string; adding: boolean; prefs: FormatPrefs };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Call only after the page has checked that the viewer is an admin. */
export async function loadBlocklistSection(db: Database, viewerId: string, params: Params): Promise<BlocklistSectionData> {
  const query = one(params[BLOCKLIST_SEARCH_PARAM])?.trim().slice(0, 100) ?? "";
  const [list, prefs] = await Promise.all([listBlocklist(db, { query }), viewerPrefs(db, viewerId)]);
  return { ...list, query, adding: one(params[BLOCKLIST_SHEET_PARAM]) === "add", prefs };
}
