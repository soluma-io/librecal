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

export type OrganizationHosts = { primary: string | null; hosts: string[] };

export class DomainDirectory {
  private readonly hosts = new Map<string, { organizationId: Promise<string | null>; expiresAt: number; known: boolean }>();
  private readonly hostsOf = new TtlCache<OrganizationHosts>(KNOWN_HOST_TTL_MS, 10_000);

  constructor(
    private readonly query: DomainQuery,
    private readonly now: () => number = Date.now,
  ) {}

  /** The organization `host` serves, or null. Custom domains serve once verified. */
  organizationFor(host: string): Promise<string | null> {
    const hit = this.hosts.get(host);
    if (hit && hit.expiresAt > this.now()) return hit.organizationId;
    // Full (a flood of made-up hosts): drop expired and unknown hosts, never the known ones.
    if (this.hosts.size >= 10_000) for (const [name, e] of this.hosts) if (!e.known || e.expiresAt <= this.now()) this.hosts.delete(name);
    const organizationId = this.query(
      `SELECT "organization_id" FROM "organization_domain" WHERE "host" = $1 AND ("kind" = 'subdomain' OR "verified_at" IS NOT NULL)`,
      [host],
    ).then(({ rows }) => (rows[0]?.organization_id as string | undefined) ?? null);
    const entry = { organizationId, expiresAt: this.now() + KNOWN_HOST_TTL_MS, known: false };
    this.hosts.set(host, entry);
    organizationId.then(
      (found) => {
        if (found === null) entry.expiresAt = this.now() + UNKNOWN_HOST_TTL_MS;
        else entry.known = true;
      },
      () => this.hosts.delete(host), // never cache failures
    );
    return organizationId;
  }

  /** An organization's hosts that serve, its primary first. */
  hostsFor(organizationId: string): Promise<OrganizationHosts> {
    return this.hostsOf.get(organizationId, async () => {
      const { rows } = await this.query(
        `SELECT "host", "is_primary" FROM "organization_domain"
          WHERE "organization_id" = $1 AND ("kind" = 'subdomain' OR "verified_at" IS NOT NULL)
          ORDER BY "is_primary" DESC, "created_at", "host"`,
        [organizationId],
      );
      const hosts = rows.map((row) => row.host as string);
      return { primary: (rows.find((row) => row.is_primary)?.host as string | undefined) ?? null, hosts };
    });
  }

  clear(): void {
    this.hosts.clear();
    this.hostsOf.clear();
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
    return { pool, directory: new DomainDirectory((text, values) => pool.query(text, values)) };
  })();
  return globalForDomains.__meetpadDomains.directory;
}
