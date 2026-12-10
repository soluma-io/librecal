import { randomBytes } from "node:crypto";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { organization, organizationDomain } from "@/db/schema";
import { type AuditActor, recordAudit } from "@/features/audit/server/record";
import { EntitlementError, entitlementsFor } from "@/lib/entitlements";
import { logger } from "@/lib/logger";
import { checkChallenge, type CheckResult, type TxtLookup } from "@/lib/tenant/dns";
import { normalizeHost } from "@/lib/tenant/domains";

/**
 * Custom domains (ADR-0023, Stage 7). An organization's administrator adds a host of their own
 * (`book.acme.com`), publishes the TXT record `_meetpad-challenge.{host}` with the token shown, and
 * verifies it. From then on the host serves the organization: `proxy.ts` resolves it, the reverse
 * proxy's on-demand TLS gets a certificate for it (`/api/platform/v1/domains/allowed`), and the
 * administrator may make it the primary domain that links use. A re-check job takes the
 * verification back when the record is gone for longer than the grace period.
 *
 * `organization_domain` is server-wide and the app role may only read it, so every function here
 * runs on the owner's connection and names the organization explicitly. Callers pass the
 * organization of the request (the host's), never one from the client.
 */

/** At most this many custom domains per organization. */
export const MAX_CUSTOM_DOMAINS = 10;
/** A verified domain whose TXT record is gone keeps serving this long (DNS edits, provider moves). */
export const GRACE_MS = 72 * 3_600_000;
/** A claim nobody verified for this long may be taken by another organization that adds the host. */
export const PENDING_TTL_MS = 7 * 24 * 3_600_000;

export type DomainErrorCode = "invalid" | "reserved" | "taken" | "limit" | "entitlement" | "not_found" | "not_serving" | "not_custom";

/** Messages stay English (the platform API and CLI share them); the admin screen translates them. */
const MESSAGES: Record<DomainErrorCode, string> = {
  invalid: "Enter a domain name such as book.example.com, without https:// or a path.",
  reserved: "This domain belongs to this server. Choose a domain of your own.",
  taken: "This domain is already in use by another organization.",
  limit: `An organization can have at most ${MAX_CUSTOM_DOMAINS} custom domains.`,
  entitlement: "This organization's plan does not include custom domains.",
  not_found: "There is no such domain for this organization.",
  not_serving: "Verify the domain before you make it the primary domain.",
  not_custom: "This domain is the organization's own address on this server and cannot be removed.",
};

export class DomainError extends Error {
  constructor(readonly code: DomainErrorCode) {
    super(MESSAGES[code]);
    this.name = "DomainError";
  }
}

export type DomainView = {
  host: string;
  kind: "subdomain" | "custom";
  isPrimary: boolean;
  /** Serves the organization: a subdomain, or a verified custom domain. */
  serving: boolean;
  verifiedAt: Date | null;
  createdAt: Date;
  /** The TXT record's value (custom domains). */
  token: string | null;
  checkedAt: Date | null;
  checkResult: CheckResult | null;
  /** A verified domain whose record is gone: it stops serving at `failingSince + GRACE_MS`. */
  failingSince: Date | null;
  /** Unverified since then (added, or lost its verification). */
  pendingSince: Date;
};

type Row = typeof organizationDomain.$inferSelect;

const viewOf = (row: Row): DomainView => ({
  host: row.host,
  kind: row.kind as DomainView["kind"],
  isPrimary: row.isPrimary,
  serving: row.kind === "subdomain" || row.verifiedAt !== null,
  verifiedAt: row.verifiedAt,
  createdAt: row.createdAt,
  token: row.verificationToken,
  checkedAt: row.checkedAt,
  checkResult: row.checkResult as CheckResult | null,
  failingSince: row.failingSince,
  pendingSince: pendingSince(row),
});

/** A fresh verification token: what the TXT record must hold. */
export const newVerificationToken = (): string => `mp-${randomBytes(16).toString("hex")}`;

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * The host of what an administrator typed (`https://Book.Acme.com/` is `book.acme.com`), or the
 * reason it can't be a custom domain: not a domain name (a single label, an IP address, a port, a
 * path), or a name of this server's own (the host of its own URL, any of the platform's base
 * domains, one per offer, or any host under one).
 */
export type ServerNames = { appUrl: string; baseDomains?: readonly string[] };

export function customHostFrom(input: string, server: ServerNames): { host: string } | { error: "invalid" | "reserved" } {
  const trimmed = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
  const host = normalizeHost(trimmed);
  if (!host || host !== trimmed.replace(/\.$/, "") || IPV4.test(host)) return { error: "invalid" };
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label)) || /^\d+$/.test(labels.at(-1)!)) return { error: "invalid" };
  const own = new URL(server.appUrl).hostname.toLowerCase();
  const bases = (server.baseDomains ?? []).map((base) => base.toLowerCase());
  if (host === own || bases.some((base) => host === base || host.endsWith(`.${base}`))) return { error: "reserved" };
  return { host };
}

/**
 * What a custom domain's CNAME points at: the organization's own subdomain on this server, the
 * one under the base domain of its offer when it has one (0.34), else its first. Primary first.
 */
export function cnameTargetFor(domains: readonly Pick<DomainView, "host" | "kind">[], baseDomain: string | null): string | null {
  const subdomains = domains.filter((d) => d.kind === "subdomain");
  const own = baseDomain ? subdomains.find((d) => d.host === baseDomain || d.host.endsWith(`.${baseDomain}`)) : undefined;
  return (own ?? subdomains[0])?.host ?? null;
}

/** Since when a custom domain has waited for verification; hosts from before 0.33 have only `createdAt`. */
const pendingSince = (row: Pick<Row, "pendingSince" | "createdAt">): Date => row.pendingSince ?? row.createdAt;

/**
 * Locks the organization's row: one organization's changes to its domains (and to its plan, which
 * the platform API makes under the same lock) run one at a time.
 */
const lockOrganization = (tx: Tx, organizationId: string) => tx.select({ id: organization.id }).from(organization).where(eq(organization.id, organizationId)).for("update");

/** Postgres' unique_violation: another transaction inserted the same host first. */
const isUniqueViolation = (error: unknown): boolean => {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) if ((e as { code?: unknown }).code === "23505") return true;
  return false;
};

/** Sets the transaction's organization, so column defaults and the audit log belong to it. */
const actAs = (tx: Tx, organizationId: string) => tx.execute(sql`SELECT set_config('app.organization_id', ${organizationId}, true)`);

export type DomainActor = { actor: AuditActor | null; ip?: string | null; userAgent?: string | null };

const auditMeta = (who: DomainActor) => ({ actor: who.actor, ip: who.ip ?? null, userAgent: who.userAgent ?? null });

/** The organization's hosts: its primary first, then subdomains, then custom domains by age. */
export async function listDomains(db: Database | Tx, organizationId: string): Promise<DomainView[]> {
  const rows = await db
    .select()
    .from(organizationDomain)
    .where(eq(organizationDomain.organizationId, organizationId))
    .orderBy(sql`${organizationDomain.isPrimary} DESC`, sql`${organizationDomain.kind} = 'custom'`, asc(organizationDomain.createdAt), asc(organizationDomain.host));
  return rows.map(viewOf);
}

async function findDomain(tx: Database | Tx, organizationId: string, host: string): Promise<Row> {
  const normalized = normalizeHost(host);
  const [row] = normalized
    ? await tx
        .select()
        .from(organizationDomain)
        .where(and(eq(organizationDomain.host, normalized), eq(organizationDomain.organizationId, organizationId)))
        .for("update")
    : [];
  if (!row) throw new DomainError("not_found");
  return row;
}

async function assertAllowed(db: Database | Tx, organizationId: string): Promise<void> {
  if (!(await entitlementsFor(db, organizationId)).customDomains) throw new DomainError("entitlement");
}

/**
 * Makes sure the organization has a primary host that serves: when its primary stopped serving (or
 * was removed), the oldest subdomain takes over, else the oldest serving host.
 */
async function ensurePrimary(tx: Tx, organizationId: string): Promise<void> {
  const rows = await tx
    .select()
    .from(organizationDomain)
    .where(eq(organizationDomain.organizationId, organizationId))
    .orderBy(sql`${organizationDomain.kind} = 'custom'`, asc(organizationDomain.createdAt), asc(organizationDomain.host));
  const serving = rows.filter((row) => row.kind === "subdomain" || row.verifiedAt !== null);
  const primary = rows.find((row) => row.isPrimary);
  if (primary && serving.includes(primary)) return;
  if (primary) await tx.update(organizationDomain).set({ isPrimary: false }).where(eq(organizationDomain.host, primary.host));
  if (serving[0]) await tx.update(organizationDomain).set({ isPrimary: true }).where(eq(organizationDomain.host, serving[0].host));
}

/**
 * Adds a custom domain, not yet verified, with a fresh token. Refused when the plan has no custom
 * domains, past MAX_CUSTOM_DOMAINS, for one of the server's own names, and for a host another
 * organization uses (one it claimed and never verified is free again after PENDING_TTL_MS).
 */
export async function addCustomDomain(
  db: Database,
  input: { organizationId: string; host: string; server: ServerNames; now?: number } & DomainActor,
): Promise<DomainView> {
  const parsed = customHostFrom(input.host, input.server);
  if ("error" in parsed) throw new DomainError(parsed.error);
  const { host } = parsed;
  const now = input.now ?? Date.now();
  const row = await db.transaction(async (tx) => {
    await actAs(tx, input.organizationId);
    // One organization's changes to its domains run one at a time (the limit counts them).
    await lockOrganization(tx, input.organizationId);
    await assertAllowed(tx, input.organizationId);
    const [existing] = await tx.select().from(organizationDomain).where(eq(organizationDomain.host, host)).for("update");
    if (existing && existing.organizationId === input.organizationId) return existing;
    if (existing) {
      const abandoned = existing.kind === "custom" && existing.verifiedAt === null && now - pendingSince(existing).getTime() >= PENDING_TTL_MS;
      if (!abandoned) throw new DomainError("taken");
      await tx.delete(organizationDomain).where(eq(organizationDomain.host, host));
      await actAs(tx, existing.organizationId);
      await recordAudit(tx, { action: "domain.removed", actor: null, target: { type: "domain", id: host, label: host }, data: { reason: "claimed_elsewhere" } });
      await actAs(tx, input.organizationId);
    }
    const [{ value }] = await tx
      .select({ value: sql<number>`count(*)::int` })
      .from(organizationDomain)
      .where(and(eq(organizationDomain.organizationId, input.organizationId), eq(organizationDomain.kind, "custom")));
    if (value >= MAX_CUSTOM_DOMAINS) throw new DomainError("limit");
    const [inserted] = await tx
      .insert(organizationDomain)
      .values({ host, organizationId: input.organizationId, kind: "custom", isPrimary: false, verificationToken: newVerificationToken(), createdAt: new Date(now), pendingSince: new Date(now) })
      .returning();
    await recordAudit(tx, { action: "domain.added", ...auditMeta(input), target: { type: "domain", id: host, label: host } });
    return inserted;
  }).catch((error: unknown) => {
    // Another organization added the same new host at the same moment, and won.
    throw isUniqueViolation(error) ? new DomainError("taken") : error;
  });
  return viewOf(row);
}

/**
 * Looks the domain's TXT record up now. Found: the domain is verified (if it wasn't) and serves.
 * Not found: an unverified domain stays so, and a verified one is left to the re-check job's grace
 * period. Returns what the lookup found and the domain as it is now.
 */
export async function verifyCustomDomain(
  db: Database,
  input: { organizationId: string; host: string; lookup: TxtLookup; now?: number } & DomainActor,
): Promise<{ result: CheckResult; domain: DomainView }> {
  const now = new Date(input.now ?? Date.now());
  const [current] = await db
    .select()
    .from(organizationDomain)
    .where(and(eq(organizationDomain.host, normalizeHost(input.host) ?? ""), eq(organizationDomain.organizationId, input.organizationId)));
  if (!current) throw new DomainError("not_found");
  if (current.kind !== "custom" || (current.verifiedAt !== null && !current.verificationToken)) return { result: "ok", domain: viewOf(current) };
  if (current.verifiedAt === null) await assertAllowed(db, input.organizationId);
  if (!current.verificationToken) {
    // Added before 0.33 and not verified (or verified by hand, then taken back): it gets a token now,
    // and its record has yet to be published.
    const row = await db.transaction(async (tx) => {
      await actAs(tx, input.organizationId);
      const row = await findDomain(tx, input.organizationId, current.host);
      if (row.verificationToken) return row;
      const [updated] = await tx
        .update(organizationDomain)
        .set({ verificationToken: newVerificationToken(), pendingSince: now, checkedAt: now, checkResult: "missing" })
        .where(eq(organizationDomain.host, row.host))
        .returning();
      return updated;
    });
    return { result: "missing", domain: viewOf(row) };
  }
  // The lookup runs outside the transaction: DNS can take seconds.
  const result = await checkChallenge(input.lookup, current.host, current.verificationToken);
  const row = await db.transaction(async (tx) => {
    await actAs(tx, input.organizationId);
    await lockOrganization(tx, input.organizationId);
    const row = await findDomain(tx, input.organizationId, current.host);
    if (row.verificationToken !== current.verificationToken) return row; // removed and added again meanwhile
    const verifies = result === "ok" && row.verifiedAt === null;
    // The plan again, under the lock: a change to it made during the lookup counts.
    if (verifies) await assertAllowed(tx, input.organizationId);
    const [updated] = await tx
      .update(organizationDomain)
      .set({
        checkedAt: now,
        checkResult: result,
        ...(result === "ok" && { failingSince: null }),
        ...(verifies && { verifiedAt: now, pendingSince: null }),
      })
      .where(eq(organizationDomain.host, row.host))
      .returning();
    if (verifies) await recordAudit(tx, { action: "domain.verified", ...auditMeta(input), target: { type: "domain", id: row.host, label: row.host } });
    return updated;
  });
  return { result, domain: viewOf(row) };
}

/** Removes a custom domain. When it was the primary, the organization's subdomain takes over. */
export async function removeCustomDomain(db: Database, input: { organizationId: string; host: string } & DomainActor): Promise<void> {
  await db.transaction(async (tx) => {
    await actAs(tx, input.organizationId);
    await lockOrganization(tx, input.organizationId);
    const row = await findDomain(tx, input.organizationId, input.host);
    if (row.kind !== "custom") throw new DomainError("not_custom");
    await tx.delete(organizationDomain).where(eq(organizationDomain.host, row.host));
    await ensurePrimary(tx, input.organizationId);
    await recordAudit(tx, { action: "domain.removed", ...auditMeta(input), target: { type: "domain", id: row.host, label: row.host }, data: { wasPrimary: row.isPrimary } });
  });
}

/**
 * Makes a host the organization's primary domain: its links (booking pages, embeds, emails,
 * calendar files) use it from then on. Only a host that serves: a subdomain or a verified custom
 * domain. Sign-in stays on the organization's subdomain (`signInHost`), whatever is primary.
 */
export async function setPrimaryDomain(db: Database, input: { organizationId: string; host: string } & DomainActor): Promise<void> {
  await db.transaction(async (tx) => {
    await actAs(tx, input.organizationId);
    await lockOrganization(tx, input.organizationId);
    const row = await findDomain(tx, input.organizationId, input.host);
    if (row.isPrimary) return;
    if (row.kind === "custom") {
      if (row.verifiedAt === null) throw new DomainError("not_serving");
      await assertAllowed(tx, input.organizationId);
    }
    await tx.update(organizationDomain).set({ isPrimary: false }).where(eq(organizationDomain.organizationId, input.organizationId));
    await tx.update(organizationDomain).set({ isPrimary: true }).where(eq(organizationDomain.host, row.host));
    await recordAudit(tx, { action: "domain.primary_changed", ...auditMeta(input), target: { type: "domain", id: row.host, label: row.host } });
  });
}

/**
 * Takes the verification of an organization's custom domains back, inside the caller's
 * transaction (as the organization): its plan no longer includes them. The rows stay, so verifying
 * again works once the plan does. Returns the hosts that stopped serving.
 */
export async function withdrawCustomDomains(
  tx: Tx,
  organizationId: string,
  reason: "plan" | "record_missing",
  hosts?: string[],
  now: number = Date.now(),
): Promise<string[]> {
  await lockOrganization(tx, organizationId);
  const rows = await tx
    .select({ host: organizationDomain.host })
    .from(organizationDomain)
    .where(and(eq(organizationDomain.organizationId, organizationId), eq(organizationDomain.kind, "custom"), isNotNull(organizationDomain.verifiedAt)));
  const withdrawn = rows.map((row) => row.host).filter((host) => !hosts || hosts.includes(host));
  for (const host of withdrawn) {
    await tx.update(organizationDomain).set({ verifiedAt: null, failingSince: null, isPrimary: false, pendingSince: new Date(now) }).where(eq(organizationDomain.host, host));
    await recordAudit(tx, { action: "domain.unverified", actor: null, target: { type: "domain", id: host, label: host }, data: { reason } });
  }
  if (withdrawn.length) await ensurePrimary(tx, organizationId);
  return withdrawn;
}

export type RecheckSummary = { checked: number; verified: number; failing: number; unverified: number; withdrawnForPlan: number };

/**
 * The re-check job (ADR-0023, Stage 7), across every organization, on the owner's connection:
 *
 * - a verified domain whose record is still there is fine (a `failingSince` is cleared);
 * - one whose record is gone (`missing` or `mismatch`) starts its grace period, and stops serving
 *   when the record has been gone for `graceMs` (default GRACE_MS): its verification is taken back,
 *   and when it was the primary the organization's subdomain takes over;
 * - a failed lookup (`error`: timeout, server failure) changes nothing;
 * - a domain waiting for verification (for less than PENDING_TTL_MS) is verified once its
 *   record appears, so the administrator needn't come back to press Verify;
 * - an organization whose plan no longer includes custom domains loses their verification at once.
 */
export async function recheckCustomDomains(db: Database, deps: { lookup: TxtLookup; now?: number; graceMs?: number }): Promise<RecheckSummary> {
  const now = deps.now ?? Date.now();
  const graceMs = deps.graceMs ?? GRACE_MS;
  const summary: RecheckSummary = { checked: 0, verified: 0, failing: 0, unverified: 0, withdrawnForPlan: 0 };
  const rows = await db
    .select()
    .from(organizationDomain)
    .where(and(eq(organizationDomain.kind, "custom"), isNotNull(organizationDomain.verificationToken)))
    .orderBy(asc(organizationDomain.organizationId), asc(organizationDomain.host));
  const allowed = new Map<string, boolean>();
  for (const row of rows) {
    if (!allowed.has(row.organizationId)) allowed.set(row.organizationId, (await entitlementsFor(db, row.organizationId)).customDomains);
    if (!allowed.get(row.organizationId)) {
      if (row.verifiedAt === null) continue;
      summary.withdrawnForPlan += (
        await db.transaction(async (tx) => {
          await actAs(tx, row.organizationId);
          return withdrawCustomDomains(tx, row.organizationId, "plan", [row.host], now);
        })
      ).length;
      continue;
    }
    const pending = row.verifiedAt === null;
    if (pending && now - pendingSince(row).getTime() >= PENDING_TTL_MS) continue;
    summary.checked++;
    const result = await checkChallenge(deps.lookup, row.host, row.verificationToken!);
    const outcome = await db.transaction(async (tx) => {
      await actAs(tx, row.organizationId);
      await lockOrganization(tx, row.organizationId); // before the domain's row, as everywhere else
      const [fresh] = await tx.select().from(organizationDomain).where(eq(organizationDomain.host, row.host)).for("update");
      // Removed, added again or moved meanwhile: not this row any more.
      if (!fresh || fresh.organizationId !== row.organizationId || fresh.verificationToken !== row.verificationToken) return "skipped";
      const checked = { checkedAt: new Date(now), checkResult: result };
      if (result === "error") {
        await tx.update(organizationDomain).set(checked).where(eq(organizationDomain.host, fresh.host));
        return "skipped";
      }
      if (result === "ok") {
        await tx
          .update(organizationDomain)
          .set({ ...checked, failingSince: null, ...(fresh.verifiedAt === null && { verifiedAt: new Date(now), pendingSince: null }) })
          .where(eq(organizationDomain.host, fresh.host));
        if (fresh.verifiedAt !== null) return "fine";
        await recordAudit(tx, { action: "domain.verified", actor: null, target: { type: "domain", id: fresh.host, label: fresh.host }, data: { via: "recheck" } });
        return "verified";
      }
      if (fresh.verifiedAt === null) {
        await tx.update(organizationDomain).set(checked).where(eq(organizationDomain.host, fresh.host));
        return "skipped";
      }
      const since = fresh.failingSince ?? new Date(now);
      if (now - since.getTime() < graceMs) {
        await tx.update(organizationDomain).set({ ...checked, failingSince: since }).where(eq(organizationDomain.host, fresh.host));
        return "failing";
      }
      await tx.update(organizationDomain).set(checked).where(eq(organizationDomain.host, fresh.host));
      await withdrawCustomDomains(tx, row.organizationId, "record_missing", [fresh.host], now);
      return "unverified";
    });
    if (outcome === "verified") summary.verified++;
    else if (outcome === "failing") summary.failing++;
    else if (outcome === "unverified") summary.unverified++;
  }
  if (summary.verified || summary.unverified || summary.withdrawnForPlan) logger.info("domains.rechecked", summary);
  return summary;
}

/** Whether `error` is a refusal the admin screen shows as is (a DomainError or a plan's limit). */
export function domainRefusal(error: unknown): DomainError | null {
  if (error instanceof DomainError) return error;
  if (error instanceof EntitlementError && error.entitlement === "custom_domains") return new DomainError("entitlement");
  return null;
}
