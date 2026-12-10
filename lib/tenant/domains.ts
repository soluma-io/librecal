import { Pool } from "pg";
import { TtlCache } from "@/lib/ttl-cache";

/**
 * Host names to organizations (ADR-0023, Stage 2), from the server-wide `organization_domain`
 * table. `proxy.ts` asks on every request of a server with several organizations, so answers are
 * cached per process: a known host for a minute, an unknown one for a few seconds (a new domain
 * row serves soon after it is added, and a flood of made-up hosts costs one query per few seconds
 * each, not one per request).
 */

export const KNOWN_HOST_TTL_MS = 60_000;
export const UNKNOWN_HOST_TTL_MS = 5_000;
/** How long a process keeps an organization's status (ADR-0023, Stage 5); the platform API clears its own. */
export const STATUS_TTL_MS = 15_000;

/** The host part of a Host header, lower case, without port or trailing dot; null when malformed. */
export function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let host = raw.trim().toLowerCase();
  if (host.startsWith("[")) return null; // IPv6 literals never name an organization
  host = host.replace(/:\d+$/, "").replace(/\.$/, "");
  if (!host || host.length > 253 || !/^[a-z0-9.-]+$/.test(host)) return null;
  return host;
}

/** The origin of `host`, with the scheme (and port, for a local server) of `appUrl`. */
export function originForHost(host: string, appUrl: string): string {
  const base = new URL(appUrl);
  return `${base.protocol}//${host}${base.port ? `:${base.port}` : ""}`;
}

export type DomainQuery = (text: string, values: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

/**
 * An organization's hosts that serve. `primary` is what its links use (it may be a custom domain,
 * Stage 7); `signIn` is where people sign in and its identity providers send them back: its
 * primary when that is a subdomain of the server's, else its first subdomain. Custom domains are
 * for booking pages; registrations at identity providers never have to follow them.
 */
export type OrganizationHosts = { primary: string | null; signIn: string | null; hosts: string[] };

/** What a host serves: an organization, and whether the host is one of its custom domains. */
export type HostEntry = { organizationId: string; custom: boolean };

/** An organization's status (`active`, `suspended`, `cancelled`), or null when there is no such organization. */
export type StatusQuery = (organizationId: string) => Promise<string | null>;

/** The status that serves; anything else (or no row) serves nobody. */
export const SERVING_STATUS = "active";

export class DomainDirectory {
  private readonly hosts = new Map<string, { entry: Promise<HostEntry | null>; expiresAt: number; known: boolean }>();
  private readonly hostsOf = new TtlCache<OrganizationHosts>(KNOWN_HOST_TTL_MS, 10_000);
  private readonly statuses: TtlCache<string | null>;

  constructor(
    private readonly query: DomainQuery,
    private readonly now: () => number = Date.now,
    private readonly statusQuery?: StatusQuery,
  ) {
    this.statuses = new TtlCache<string | null>(STATUS_TTL_MS, 10_000, now);
  }

  /**
   * The organization's status, cached for a few seconds (failures are not cached). Asked only on a
   * server with several organizations, for each request on an organization's host.
   */
  statusOf(organizationId: string): Promise<string | null> {
    const statusQuery = this.statusQuery;
    if (!statusQuery) return Promise.reject(new Error("This directory reads no statuses"));
    return this.statuses.get(organizationId, () => statusQuery(organizationId));
  }

  /** Whether the organization serves people, booking pages and jobs: only an `active` one does. */
  async isServing(organizationId: string): Promise<boolean> {
    return (await this.statusOf(organizationId)) === SERVING_STATUS;
  }

  /** Reads the organization's status afresh next time (after the platform API changed it). */
  forgetStatus(organizationId: string): void {
    this.statuses.forget(organizationId);
  }

  /** The organization `host` serves, or null. Custom domains serve once verified. */
  async organizationFor(host: string): Promise<string | null> {
    return (await this.hostEntry(host))?.organizationId ?? null;
  }

  /** What `host` serves, or null; cached like `organizationFor`. */
  hostEntry(host: string): Promise<HostEntry | null> {
    const hit = this.hosts.get(host);
    if (hit && hit.expiresAt > this.now()) return hit.entry;
    // Full (a flood of made-up hosts): drop expired and unknown hosts, never the known ones.
    if (this.hosts.size >= 10_000) for (const [name, e] of this.hosts) if (!e.known || e.expiresAt <= this.now()) this.hosts.delete(name);
    const found = this.query(
      `SELECT "organization_id", "kind" FROM "organization_domain" WHERE "host" = $1 AND ("kind" = 'subdomain' OR "verified_at" IS NOT NULL)`,
      [host],
    ).then(({ rows }): HostEntry | null => (rows[0] ? { organizationId: rows[0].organization_id as string, custom: rows[0].kind === "custom" } : null));
    const entry = { entry: found, expiresAt: this.now() + KNOWN_HOST_TTL_MS, known: false };
    this.hosts.set(host, entry);
    found.then(
      (value) => {
        if (value === null) entry.expiresAt = this.now() + UNKNOWN_HOST_TTL_MS;
        else entry.known = true;
      },
      () => this.hosts.delete(host), // never cache failures
    );
    return found;
  }

  /** An organization's hosts that serve, its primary first. */
  hostsFor(organizationId: string): Promise<OrganizationHosts> {
    return this.hostsOf.get(organizationId, async () => {
      const { rows } = await this.query(
        `SELECT "host", "is_primary", "kind" FROM "organization_domain"
          WHERE "organization_id" = $1 AND ("kind" = 'subdomain' OR "verified_at" IS NOT NULL)
          ORDER BY "is_primary" DESC, "created_at", "host"`,
        [organizationId],
      );
      const hosts = rows.map((row) => row.host as string);
      const primary = (rows.find((row) => row.is_primary)?.host as string | undefined) ?? null;
      const signIn = (rows.find((row) => row.kind !== "custom")?.host as string | undefined) ?? primary ?? hosts[0] ?? null;
      return { primary, signIn, hosts };
    });
  }

  clear(): void {
    this.hosts.clear();
    this.hostsOf.clear();
    this.statuses.clear();
  }
}

/**
 * Reads an organization's status with the app role, which sees only the `organization` row of the
 * organization its connection works as (ADR-0023): so the read sets it, for this transaction only.
 */
export async function readStatus(pool: Pool, organizationId: string): Promise<string | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.organization_id', $1, true)", [organizationId]);
    const { rows } = await client.query(`SELECT "status" FROM "organization" WHERE "id" = $1`, [organizationId]);
    await client.query("COMMIT");
    return (rows[0]?.status as string | undefined) ?? null;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// One directory per process, on globalThis: proxy.ts and the app's bundles share it.
const globalForDomains = globalThis as unknown as { __meetpadDomains?: { directory: DomainDirectory; pool: Pool } };

/**
 * The process's directory. Its small pool connects with `DATABASE_URL`: the table is server-wide,
 * and the app role may read it.
 */
export function domainDirectory(): DomainDirectory {
  globalForDomains.__meetpadDomains ??= (() => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    const pool = new Pool({ connectionString, max: 2 });
    return { pool, directory: new DomainDirectory((text, values) => pool.query(text, values), Date.now, (id) => readStatus(pool, id)) };
  })();
  return globalForDomains.__meetpadDomains.directory;
}
