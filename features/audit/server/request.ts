import "server-only";
import { headers } from "next/headers";
import { getEnv } from "@/lib/env";
import { getSession } from "@/lib/auth/session";
import { type AuditSource, auditSourceOf } from "./source";

type Person = { id: string; name?: string | null; email?: string | null };

/**
 * The audit source of a server action or route handler: the signed-in person, the client address
 * (right-most untrusted X-Forwarded-For hop, TRUSTED_PROXIES) and the user agent, plus the admin
 * behind an impersonated session.
 */
export async function requestAuditSource(user: Person): Promise<AuditSource> {
  const session = await getSession();
  const impersonatedBy = (session?.session as { impersonatedBy?: string | null } | undefined)?.impersonatedBy ?? null;
  return auditSourceOf(user, await headers(), getEnv().TRUSTED_PROXIES, impersonatedBy);
}
