import { z } from "zod";

/**
 * The blocklist's rules (ADM-015), pure: how an entry is written down and which entry an email
 * address hits. Entries are stored lower case, as `normalizeEntry` returns them.
 *
 * - An **email** entry blocks that exact address, compared case-insensitively. Sub-addresses are
 *   not folded: `ada+promo@example.com` and `ada@example.com` are different entries, because the
 *   part before the `@` belongs to the mail provider and folding it would guess at its rules. A
 *   wider block is a domain entry.
 * - A **domain** entry blocks that domain and every subdomain: `example.com` blocks
 *   `a@example.com` and `a@mail.example.com`, never `a@notexample.com`.
 */

export type BlocklistKind = "email" | "domain";
export type BlocklistMatchable = { id: string; kind: BlocklistKind; value: string };

const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
/** Two labels at least: a whole top-level domain is too wide to block by accident. */
const HOST = new RegExp(`^(?:${LABEL}\\.)+${LABEL}$`);
const EMAIL = z.email().max(254);

/** Normalises what an admin typed: trimmed and lower case; a domain loses a leading `@` or `*.` and a final dot. */
export function normalizeEntry(kind: BlocklistKind, raw: string): { ok: true; value: string } | { ok: false } {
  const value = raw.trim().toLowerCase();
  if (kind === "email") return EMAIL.safeParse(value).success ? { ok: true, value } : { ok: false };
  const host = value.replace(/^(?:@|\*\.)/, "").replace(/\.$/, "");
  return host.length <= 253 && HOST.test(host) ? { ok: true, value: host } : { ok: false };
}

/** The values in a paste: one per line, or separated by commas, semicolons or spaces. */
export function splitEntryLines(text: string): string[] {
  return text.split(/[\s,;]+/).filter(Boolean);
}

/** The address's domain and each parent domain, most specific first: `a@x.example.com` → x.example.com, example.com, com. */
export function domainCandidates(email: string): string[] {
  const at = email.lastIndexOf("@");
  const domain = at < 0 ? "" : email.slice(at + 1).trim().toLowerCase().replace(/\.$/, "");
  if (!domain) return [];
  const labels = domain.split(".");
  return labels.map((_, i) => labels.slice(i).join(".")).filter(Boolean);
}

/** The entry that blocks `email`, or null: an email entry first, else the most specific domain entry. */
export function matchBlocklist<T extends BlocklistMatchable>(entries: readonly T[], email: string): T | null {
  const address = email.trim().toLowerCase();
  const exact = entries.find((e) => e.kind === "email" && e.value === address);
  if (exact) return exact;
  for (const domain of domainCandidates(address)) {
    const hit = entries.find((e) => e.kind === "domain" && e.value === domain);
    if (hit) return hit;
  }
  return null;
}
