import { and, eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { account, credential, profileSettings, user } from "@/db/schema";
import { OIDC_PROVIDER_ID } from "@/lib/auth/oidc";
import type { OidcSignIn } from "@/lib/auth/oidc-tokens";
import type { Env } from "@/lib/env";
import { IntegrationError } from "@/lib/integrations/errors";
import { OIDC_CALDAV_PROVIDER_ID } from "@/lib/integrations/oidc-caldav";
import { getProvider } from "@/lib/integrations/registry";
import { errorSummary, logger } from "@/lib/logger";
import { connectAccount, ensureDestination } from "./connections";
import type { IntegrationDeps } from "./credentials";

/**
 * Calendars from the sign-in provider (INT-017). Each OIDC sign-in hands its tokens here (after
 * the sign-in has succeeded, see lib/auth/auth.ts); they become the person's `oidc_caldav`
 * credential through the normal connect path, which lists the calendars and applies the usual
 * defaults. Removing the connection turns this off for later sign-ins (`disconnectAccount`).
 */

/** False once the person removed the connection; sign-ins then leave their calendars alone. */
export async function calendarFromSignInWanted(db: Database, userId: string): Promise<boolean> {
  const [row] = await db.select({ on: profileSettings.calendarFromSignIn }).from(profileSettings).where(eq(profileSettings.userId, userId));
  return row?.on ?? true;
}

/** Turns calendars from sign-in back on; they connect at the person's next sign-in. */
export async function turnOnCalendarFromSignIn(db: Database, userId: string): Promise<void> {
  await db
    .insert(profileSettings)
    .values({ userId, calendarFromSignIn: true })
    .onConflictDoUpdate({ target: profileSettings.userId, set: { calendarFromSignIn: true } });
}

const ownCredential = (userId: string) => and(eq(credential.userId, userId), eq(credential.provider, OIDC_CALDAV_PROVIDER_ID));

/**
 * What the calendar settings offer for the sign-in provider's calendars, when there is no such
 * connection: "off" after the person removed it, "not_connected" when they have signed in
 * through the provider but nothing is connected (e.g. the server was unreachable then).
 */
export async function calendarFromSignInOffer(db: Database, env: Pick<Env, "oidc">, userId: string): Promise<"off" | "not_connected" | null> {
  if (!env.oidc?.caldavUrl) return null;
  if ((await db.$count(credential, ownCredential(userId))) > 0) return null;
  if (!(await calendarFromSignInWanted(db, userId))) return "off";
  const signedInThere = await db.$count(account, and(eq(account.userId, userId), eq(account.providerId, OIDC_PROVIDER_ID)));
  return signedInThere > 0 ? "not_connected" : null;
}

/** One connection per person: keep the label it was created with (the address may change). */
async function labelFor(db: Database, userId: string): Promise<string | undefined> {
  const [existing] = await db.select({ label: credential.label }).from(credential).where(ownCredential(userId));
  if (existing) return existing.label;
  const [owner] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  return owner?.email;
}

/**
 * Puts a sign-in's tokens into the person's `oidc_caldav` credential (replacing the payload and
 * clearing errors if there is one, else creating it once its calendars list), then lists the
 * calendars and adds or refreshes them with the usual defaults. Never throws: failures are logged
 * without tokens, and the sign-in itself has already completed.
 */
export async function connectCalendarFromSignIn(deps: IntegrationDeps, event: OidcSignIn): Promise<void> {
  const { userId } = event;
  try {
    if (!deps.env.oidc?.caldavUrl || !(await calendarFromSignInWanted(deps.db, userId))) return;
    const label = await labelFor(deps.db, userId);
    if (!label) return;
    const provider = getProvider(OIDC_CALDAV_PROVIDER_ID);
    const credentialId = await connectAccount(deps, { userId, provider, label, payload: event.tokens, storeFirst: true });
    // Removed while this ran: the removal wins.
    if (!(await calendarFromSignInWanted(deps.db, userId))) {
      await deps.db.delete(credential).where(and(eq(credential.id, credentialId), eq(credential.userId, userId)));
      await ensureDestination(deps.db, userId);
      return;
    }
    logger.info("calendar.sign_in_connected", { userId, credentialId });
  } catch (error) {
    logger.warn("calendar.sign_in_connect_failed", {
      userId,
      ...errorSummary(error),
      ...(error instanceof IntegrationError && { kind: error.kind, ...(error.status && { status: error.status }) }),
    });
  }
}
