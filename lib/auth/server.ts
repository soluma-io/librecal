import { after } from "next/server";
import { getDb } from "@/db/client";
import { DEFAULT_ORGANIZATION_ID } from "@/db/schema/organization";
import { isMultiTenant, requireOrganization, runAsTenant } from "@/db/tenant";
import { resolveOidcOnly } from "@/features/instance/defaults";
import { getInstanceSettings } from "@/features/instance/server/service";
import { oidcProviderKey, organizationOidcProvider } from "@/features/sso/server/oidc-provider";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { sealEmail } from "@/lib/jobs/queues";
import { organizationOrigins } from "@/lib/tenant/origin";
import { type Auth, createAuth } from "./auth";
import type { OidcSignIn } from "./oidc-tokens";

/**
 * One Better Auth instance per organization (ADR-0023), created lazily so env is only read at
 * runtime. Each one has its organization's sign-in origin as its base URL (its own subdomain, even
 * when a custom domain is its primary, Stage 7), so emailed links and callbacks point at the
 * organization's own host and identity providers keep one registered address. Its cookies are host-only (no cookie domain is
 * set), so a session never travels to another organization's host. Keyed by the origin, the
 * organization's OIDC-only choice and its identity provider as well: a change gets a fresh instance.
 */
const globalForAuth = globalThis as unknown as { __meetpadAuth?: Map<string, Auth> };

/**
 * INT-017: connects the sign-in provider's calendars once the sign-in response is sent (Next's
 * `after`, drained on graceful shutdown), so a slow or failing CalDAV server never holds up or
 * breaks a sign-in. Imported lazily: the calendar layer isn't needed for any other auth request.
 */
function connectCalendarsAfterResponse(organizationId: string, signIn: OidcSignIn): void {
  after(() =>
    runAsTenant(organizationId, async () => {
      const [{ connectCalendarFromSignIn }, { getIntegrationDeps }] = await Promise.all([
        import("@/features/calendars/server/sign-in"),
        import("@/features/calendars/server/runtime"),
      ]);
      await connectCalendarFromSignIn(getIntegrationDeps(), signIn);
    }),
  );
}

/**
 * INT-020: after a sign-up or an account change, connects (or removes) the person's calendars
 * from the organization's delegations, when their address calls for it: a cheap check after the
 * response, then the provisioning job does the provider calls.
 */
function provisionDelegatedAfterResponse(organizationId: string, userId: string): void {
  after(() =>
    runAsTenant(organizationId, async () => {
      const { needsProvisioning } = await import("@/features/delegation/server/provision");
      if (await needsProvisioning(getDb(), userId)) await enqueue("delegationProvision", { userId });
    }),
  );
}

/** The auth instance of the current organization (the request's host, or `runAsTenant`'s). */
export async function getAuth(): Promise<Auth> {
  const organizationId = isMultiTenant() ? await requireOrganization() : DEFAULT_ORGANIZATION_ID;
  const env = getEnv();
  const db = getDb();
  const [{ primary, signIn, others }, settings, oidc] = await Promise.all([
    organizationOrigins(organizationId, env.APP_URL),
    runAsTenant(organizationId, () => getInstanceSettings(db)),
    runAsTenant(organizationId, () => organizationOidcProvider(db, env)),
  ]);
  // OIDC-only is the operator's lock or the organization's choice (else OIDC_ONLY), and the
  // provider is the organization's own (else OIDC_* for `default`), read when the instance is built.
  const oidcOnly = resolveOidcOnly(settings, { ...env, oidc });
  const instances = (globalForAuth.__meetpadAuth ??= new Map());
  // Its base URL is where people sign in (its subdomain, Stage 7); every other host it serves,
  // the primary custom domain included, is a trusted origin.
  const trusted = [primary, ...others].filter((origin) => origin !== signIn);
  const key = `${organizationId}|${signIn}|${trusted.join(",")}|${oidcOnly ? "oidc-only" : "all"}|${oidcProviderKey(oidc)}`;
  let auth = instances.get(key);
  if (!auth) {
    for (const stale of instances.keys()) if (stale.startsWith(`${organizationId}|`)) instances.delete(stale);
    const cipher = cipherFromEnv(env).forOrganization(organizationId);
    auth = createAuth({
      db,
      env: { ...env, APP_URL: signIn, OIDC_ONLY: oidcOnly, oidc },
      trustedOrigins: trusted,
      // Links carry one-time tokens: they are sealed before they reach the job table.
      sendEmail: (request) => runAsTenant(organizationId, () => enqueue("emailSend", sealEmail(cipher, request)).then(() => undefined)),
      onOidcSignIn: (signIn) => connectCalendarsAfterResponse(organizationId, signIn),
      onUserChanged: (userId) => provisionDelegatedAfterResponse(organizationId, userId),
    });
    instances.set(key, auth);
  }
  return auth;
}
