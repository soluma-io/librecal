import { eq, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { user } from "@/db/schema";
import { isMultiTenant } from "@/lib/tenant/mode";

/**
 * Serializes every change to who is an (active) admin: first-run promotion and ADM-009 actions.
 * One key; the key of the project's earlier name was dropped after 0.24 (0.21 to 0.24 took both).
 */
export const ADMIN_ROLE_LOCK = sql`SELECT pg_advisory_xact_lock(hashtext('meetpad:first-admin'))`;

/**
 * First-run bootstrap (AUTH-005): promotes the given user to admin if the instance has no admin
 * yet. Runs after the user row is committed, under a global advisory lock, so two concurrent
 * first sign-ups can never both become admin. Returns true when the user was promoted.
 *
 * Never on a server with several organizations (ADR-0023, Stage 5): the platform invites each
 * organization's first admin, so the first account to arrive gets no say.
 */
export async function promoteIfNoAdmin(db: Database, userId: string): Promise<boolean> {
  if (isMultiTenant()) return false;
  return db.transaction(async (tx) => {
    await tx.execute(ADMIN_ROLE_LOCK);
    const [existing] = await tx.select({ id: user.id }).from(user).where(eq(user.role, "admin")).limit(1);
    if (existing) return false;
    await tx.update(user).set({ role: "admin" }).where(eq(user.id, userId));
    return true;
  });
}
