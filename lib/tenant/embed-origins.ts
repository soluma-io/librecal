import { Pool } from "pg";
import { TtlCache } from "@/lib/ttl-cache";

/**
 * Each organization's embed allow-list for `proxy.ts` (EMB-005, ADR-0023 Stage 3): the stored
 * choice in `organization_settings.embed_allowed_origins`, else EMBED_ALLOWED_ORIGINS. The proxy
 * asks only for a public booking page opened with `?embed=1`, before any Drizzle session exists,
 * so this reads with a small pool of its own. That pool connects as `DATABASE_URL`, which on a
 * server with several organizations is the app role under row-level security: each read runs in
 * a transaction that sets the organization first.
 *
 * Answers are cached per organization for a short time; a save clears the saving organization's
 * entry in its own process at once (features/instance/server/service.ts), and other processes
 * catch up within the TTL, like the settings cache.
 */

export const EMBED_ORIGINS_TTL_MS = 15_000;

/** Reads the stored allow-list of an organization: null when it has not chosen one. */
export type StoredOriginsQuery = (organizationId: string) => Promise<string | null>;

export class EmbedOriginsDirectory {
  private readonly cache = new TtlCache<string | null>(EMBED_ORIGINS_TTL_MS, 10_000);

  constructor(private readonly stored: StoredOriginsQuery) {}

  /** The organization's own list, or null when the server's applies. */
  storedFor(organizationId: string): Promise<string | null> {
    return this.cache.get(key(organizationId), () => this.stored(organizationId));
  }

  /** Forgets one organization's entry, or every entry. */
  forget(organizationId?: string): void {
    if (organizationId === undefined) this.cache.clear();
    else this.cache.forget(key(organizationId));
  }
}

// The organization ends the key, so forgetting "acme" never forgets "acme2".
const key = (organizationId: string) => `${organizationId}\u0000`;

/** One read, inside a transaction that names the organization for row-level security. */
export function storedOriginsQuery(pool: Pool): StoredOriginsQuery {
  return async (organizationId) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SELECT set_config('app.organization_id', $1, true)", [organizationId]);
      const { rows } = await client.query<{ embed_allowed_origins: string | null }>(
        `SELECT "embed_allowed_origins" FROM "organization_settings" WHERE "organization_id" = $1`,
        [organizationId],
      );
      await client.query("COMMIT");
      return rows[0]?.embed_allowed_origins ?? null;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  };
}

// One directory per process, on globalThis: proxy.ts and the app's bundles share it, so a save
// in the app clears what the proxy cached.
const globalForEmbed = globalThis as unknown as { __meetpadEmbedOrigins?: { directory: EmbedOriginsDirectory; pool: Pool } };

function directory(): EmbedOriginsDirectory {
  globalForEmbed.__meetpadEmbedOrigins ??= (() => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    const pool = new Pool({ connectionString, max: 2 });
    return { pool, directory: new EmbedOriginsDirectory(storedOriginsQuery(pool)) };
  })();
  return globalForEmbed.__meetpadEmbedOrigins.directory;
}

/**
 * The allow-list in effect for an organization, as EMBED_ALLOWED_ORIGINS reads (the raw value
 * `frameAncestorsFor` parses). A failed read allows no framing: never wider than chosen.
 */
export async function embedAllowedOrigins(organizationId: string): Promise<string | undefined> {
  try {
    return (await directory().storedFor(organizationId)) ?? process.env.EMBED_ALLOWED_ORIGINS;
  } catch {
    return "none";
  }
}

/** Clears an organization's cached list in this process (every organization's without one). */
export function forgetEmbedAllowedOrigins(organizationId?: string): void {
  globalForEmbed.__meetpadEmbedOrigins?.directory.forget(organizationId);
}
