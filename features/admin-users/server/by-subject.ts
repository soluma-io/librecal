import { and, count, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import type { Database } from "@/db/client";
import { account, session, user } from "@/db/schema";
import { OIDC_PROVIDER_ID } from "@/lib/auth/oidc";

/**
 * Soluma (AUTH-007): the identity provider's accounts hook turns an account off or on by the
 * provider's subject (`sub`, the OIDC account row's accountId), the only key the provider and
 * this app share. Off: disabledAt set and every session deleted at once, as an admin's "disable"
 * does (features/admin-users/server/service.ts); apps stop acting for a disabled account
 * (lib/api/auth.ts). On: disabledAt cleared; the person signs in again. The last active admin is
 * never turned off.
 */
export type SubjectResult =
  | { ok: true; found: number; changed: number; sessionsEnded: number }
  | { ok: false; reason: "LAST_ADMIN" };

export async function setDisabledBySubject(db: Database, sub: string, disabled: boolean, now = new Date()): Promise<SubjectResult> {
  return db.transaction(async (tx) => {
    const owners = await tx
      .select({ id: user.id, role: user.role, disabledAt: user.disabledAt })
      .from(account)
      .innerJoin(user, eq(user.id, account.userId))
      .where(and(eq(account.providerId, OIDC_PROVIDER_ID), eq(account.accountId, sub)))
      .for("update", { of: user });
    const ids = [...new Set(owners.map((o) => o.id))];
    if (!ids.length) return { ok: true, found: 0, changed: 0, sessionsEnded: 0 } as const;
    if (!disabled) {
      const changed = await tx.update(user).set({ disabledAt: null }).where(and(inArray(user.id, ids), isNotNull(user.disabledAt))).returning({ id: user.id });
      return { ok: true, found: ids.length, changed: changed.length, sessionsEnded: 0 } as const;
    }
    const admins = owners.filter((o) => o.role === "admin" && !o.disabledAt).map((o) => o.id);
    if (admins.length) {
      const [{ others }] = await tx
        .select({ others: count() })
        .from(user)
        .where(and(eq(user.role, "admin"), isNull(user.disabledAt), ...admins.map((id) => ne(user.id, id))));
      if (others === 0) return { ok: false, reason: "LAST_ADMIN" } as const;
    }
    const changed = await tx.update(user).set({ disabledAt: now }).where(and(inArray(user.id, ids), isNull(user.disabledAt))).returning({ id: user.id });
    const ended = await tx.delete(session).where(inArray(session.userId, ids)).returning({ id: session.id });
    return { ok: true, found: ids.length, changed: changed.length, sessionsEnded: ended.length } as const;
  });
}
