import { and, desc, eq, gt, isNull, lt } from "drizzle-orm";
import type { Database } from "@/db/client";
import { apiConnect, apiKey, user } from "@/db/schema";
import { type ApiScope, generateApiKey, normalizeScopes } from "@/lib/api/keys";
import { hashToken, newId, randomToken } from "@/lib/ids";

/**
 * Connecting an app (API-013), the way Nextcloud's Login Flow v2 works, so a person never copies
 * a key: the app starts a request and gets a link and a poll token; the person opens the link
 * while signed in and allows or denies; the app's next poll receives a new API key, once.
 */

export const CONNECT_TTL_MS = 20 * 60 * 1000;
export const APP_NAME_MAX = 60;

/** The name an app gives itself, cleaned for display: one line, printable, at most 60 characters. */
export function cleanAppName(value: unknown): string {
  const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim() : "";
  return text.slice(0, APP_NAME_MAX) || "An app";
}

export async function startConnect(db: Database, input: { appName: unknown; scopes: unknown; now: number }) {
  const loginToken = randomToken();
  const pollToken = randomToken();
  const expiresAt = new Date(input.now + CONNECT_TTL_MS);
  const scopes = normalizeScopes(input.scopes);
  await db.insert(apiConnect).values({
    id: newId(),
    loginTokenHash: hashToken(loginToken),
    pollTokenHash: hashToken(pollToken),
    appName: cleanAppName(input.appName),
    scopes,
    expiresAt,
  });
  return { loginToken, pollToken, expiresAt, scopes };
}

export type PendingConnect = { id: string; appName: string; scopes: ApiScope[]; expiresAt: Date; createdAt: Date };

/** The request behind a link, while it waits for an answer and has not expired. */
export async function findPendingConnect(db: Database, loginToken: string, now: number): Promise<PendingConnect | null> {
  if (!loginToken || loginToken.length > 256) return null;
  const [row] = await db
    .select()
    .from(apiConnect)
    .where(and(eq(apiConnect.loginTokenHash, hashToken(loginToken)), eq(apiConnect.status, "pending"), gt(apiConnect.expiresAt, new Date(now))));
  return row ? { id: row.id, appName: row.appName, scopes: row.scopes as ApiScope[], expiresAt: row.expiresAt, createdAt: row.createdAt } : null;
}

/** Allow or deny. False when the link is no longer waiting (answered, expired, unknown). */
export async function answerConnect(db: Database, input: { loginToken: string; userId: string; allow: boolean; now: number }): Promise<boolean> {
  if (!input.loginToken || input.loginToken.length > 256) return false;
  const rows = await db
    .update(apiConnect)
    .set(input.allow ? { status: "approved", userId: input.userId } : { status: "denied" })
    .where(and(eq(apiConnect.loginTokenHash, hashToken(input.loginToken)), eq(apiConnect.status, "pending"), gt(apiConnect.expiresAt, new Date(input.now))))
    .returning({ id: apiConnect.id });
  return rows.length === 1;
}

export type PollResult =
  | { state: "pending" }
  | { state: "gone" }
  | { state: "denied" }
  | { state: "approved"; key: string; keyPrefix: string; appName: string; scopes: ApiScope[]; user: { name: string; email: string; username: string | null } };

/**
 * One poll. An approved request becomes a key exactly once: the row is deleted in the same
 * transaction that stores the key's hash, so a second poll finds nothing.
 */
export async function pollConnect(db: Database, input: { pollToken: string; now: number }): Promise<PollResult> {
  if (!input.pollToken || input.pollToken.length > 256) return { state: "gone" };
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(apiConnect)
      .where(and(eq(apiConnect.pollTokenHash, hashToken(input.pollToken)), gt(apiConnect.expiresAt, new Date(input.now))))
      .for("update");
    if (!row) return { state: "gone" } as const;
    if (row.status === "pending") return { state: "pending" } as const;
    await tx.delete(apiConnect).where(eq(apiConnect.id, row.id));
    if (row.status === "denied" || !row.userId) return { state: "denied" } as const;
    const [owner] = await tx.select({ name: user.name, email: user.email, username: user.username, disabledAt: user.disabledAt }).from(user).where(eq(user.id, row.userId));
    if (!owner || owner.disabledAt) return { state: "denied" } as const;
    const made = generateApiKey();
    await tx.insert(apiKey).values({ id: newId(), userId: row.userId, name: row.appName, prefix: made.prefix, keyHash: made.hash, scopes: row.scopes });
    return {
      state: "approved",
      key: made.key,
      keyPrefix: made.prefix,
      appName: row.appName,
      scopes: row.scopes as ApiScope[],
      user: { name: owner.name, email: owner.email, username: owner.username },
    } as const;
  });
}

/** Maintenance: requests nobody answered or collected in time. */
export async function pruneConnects(db: Database, now: number): Promise<void> {
  await db.delete(apiConnect).where(lt(apiConnect.expiresAt, new Date(now)));
}

export type ConnectedApp = { id: string; name: string; prefix: string; scopes: ApiScope[]; createdAt: Date; lastUsedAt: Date | null };

/** The person's keys that still work, newest first (Settings > Connected apps). */
export async function listConnectedApps(db: Database, userId: string, now: number): Promise<ConnectedApp[]> {
  const rows = await db
    .select({ id: apiKey.id, name: apiKey.name, prefix: apiKey.prefix, scopes: apiKey.scopes, createdAt: apiKey.createdAt, lastUsedAt: apiKey.lastUsedAt, expiresAt: apiKey.expiresAt })
    .from(apiKey)
    .where(and(eq(apiKey.userId, userId), isNull(apiKey.revokedAt)))
    .orderBy(desc(apiKey.createdAt));
  return rows
    .filter((r) => !r.expiresAt || r.expiresAt.getTime() > now)
    .map(({ expiresAt: _e, scopes, ...r }) => ({ ...r, scopes: scopes as ApiScope[] }));
}

/** Revokes one of the person's keys. False when it isn't theirs or was revoked already. */
export async function revokeApiKey(db: Database, input: { userId: string; keyId: string; now: number }): Promise<boolean> {
  const rows = await db
    .update(apiKey)
    .set({ revokedAt: new Date(input.now) })
    .where(and(eq(apiKey.id, input.keyId), eq(apiKey.userId, input.userId), isNull(apiKey.revokedAt)))
    .returning({ id: apiKey.id });
  return rows.length === 1;
}
