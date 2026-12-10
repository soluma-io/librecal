import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/db/client";
import { account, oidcProvider, organization, session, user } from "@/db/schema";
import { DEFAULT_ORGANIZATION_ID } from "@/db/schema/organization";
import { createTenantDatabase, runAsTenant } from "@/db/tenant";
import { instanceInvitationEmail } from "@/features/admin-users/server/invitations";
import { organizationEnv, resetInstanceSettingsCache } from "@/features/instance/server/service";
import { loadOidcProvider, type ProviderEnv, resetOidcProviderCache, saveOidcProvider } from "@/features/sso/server/oidc-provider";
import { invitationEmail } from "@/features/teams/server/invitation-email";
import { ORG_CLAIM, ORG_CLAIM_SCOPE, OIDC_PROVIDER_ID } from "@/lib/auth/oidc";
import { renderEmail } from "@/lib/email/templates";
import { type IdpPerson, startFakeOidcProvider } from "./fakes/oidc-provider";
import { authRequest, resetDatabase, testAuth, testDatabase } from "./helpers";
import { appRoleUrl, createAppRole, removeOtherOrganizations } from "./tenant-helpers";

/**
 * Identity providers per organization (ADR-0023, Stage 4). Two organizations sign in through the
 * same issuer (one Zitadel instance, one organization in it each). The organization claim decides:
 * a person of A, holding a token the issuer signed for B's client, can't sign in at B. The app
 * connection is the app role under row-level security, as on a server with MULTI_TENANT=true.
 */

const A = "org_a";
const B = "org_b";
const ZITADEL_A = "300000000000000001";
const ZITADEL_B = "300000000000000002";
const client = { clientId: "meetpad-shared", clientSecret: "shared-client-secret" };

let owner: ReturnType<typeof testDatabase>;
let app: { db: Database; close: () => Promise<void> };
let idp: Awaited<ReturnType<typeof startFakeOidcProvider>>;
let env: ProviderEnv;

const cookiesOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
const setsSession = (res: Response) => res.headers.getSetCookie().some((c) => /session_token=[^;]+/.test(c));
const errorOf = (location: string | null) => new URL(location ?? "", "http://localhost:3000").searchParams.get("error");

/** The organization's auth instance, built from its own provider row, as getAuth() does. */
async function authOf(org: string) {
  return runAsTenant(org, async () => {
    const provider = await loadOidcProvider(app.db, env, org);
    return { provider, auth: testAuth(app.db, { oidc: provider }).auth };
  });
}

/** The browser at the organization's host: the button, the provider's login, the callback. */
async function signIn(org: string, person: IdpPerson, options: { emailInIdToken?: boolean } = {}) {
  const { auth } = await authOf(org);
  return runAsTenant(org, async () => {
    const start = await auth.handler(authRequest("/sign-in/social", { provider: OIDC_PROVIDER_ID, callbackURL: "/dashboard", errorCallbackURL: "/login" }));
    expect(start.status).toBe(200);
    const { url } = (await start.json()) as { url: string };
    const res = await auth.handler(new Request(idp.login(url, person, options), { headers: { cookie: cookiesOf(start) } }));
    return { authorizationUrl: new URL(url), res, location: res.headers.get("location") };
  });
}

const personOf = (zitadelOrg: string | null, sub = "zitadel-maya"): IdpPerson => ({
  sub,
  email: "maya@example.com",
  email_verified: true,
  name: "Maya",
  ...(zitadelOrg && { [ORG_CLAIM]: zitadelOrg }),
});

async function accountsIn(org: string) {
  return owner.db.select({ id: user.id, email: user.email }).from(user).where(eq(user.organizationId, org));
}

beforeAll(async () => {
  owner = testDatabase();
  await createAppRole(owner.db);
  app = createTenantDatabase(appRoleUrl(owner.url), 2);
  idp = await startFakeOidcProvider(client);
  env = {
    ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
    // The server's OIDC_* provider: `default`'s, never another organization's.
    oidc: { ...client, issuer: idp.issuer, name: "Server ID", scopes: ["openid", "email", "profile"] },
  };
});

afterAll(async () => {
  await resetDatabase(owner.db);
  await removeOtherOrganizations(owner.db);
  await idp.close();
  await app.close();
  await owner.close();
});

beforeEach(async () => {
  await resetDatabase(owner.db);
  await owner.db.delete(oidcProvider);
  await removeOtherOrganizations(owner.db);
  for (const org of [A, B]) await owner.db.insert(organization).values({ id: org, name: org.toUpperCase(), slug: org });
  // The same issuer and client for both, as when one Zitadel instance serves every organization.
  for (const [org, zitadel] of [
    [A, ZITADEL_A],
    [B, ZITADEL_B],
  ] as const) {
    await runAsTenant(org, () => saveOidcProvider(app.db, env, org, { issuer: idp.issuer, ...client, name: `${org} ID`, requiredOrgClaim: zitadel }));
  }
});

describe("the organization claim (Soluma tenants)", () => {
  it("lets a person of A sign in at A", async () => {
    const { location, res } = await signIn(A, personOf(ZITADEL_A));
    expect(location).toBe("/dashboard");
    expect(setsSession(res)).toBe(true);
    expect(await accountsIn(A)).toEqual([expect.objectContaining({ email: "maya@example.com" })]);
  });

  it("refuses a person of A at B's host, with a valid token of the same issuer, and creates nothing in B", async () => {
    // The ID token carries the claim (Zitadel with the user info in the ID token) ...
    const fromIdToken = await signIn(B, personOf(ZITADEL_A));
    expect(errorOf(fromIdToken.location)).toBe("organization_mismatch");
    expect(setsSession(fromIdToken.res)).toBe(false);
    // ... or only userinfo does (the ID token has only the subject).
    const fromUserinfo = await signIn(B, personOf(ZITADEL_A), { emailInIdToken: false });
    expect(errorOf(fromUserinfo.location)).toBe("organization_mismatch");
    expect(setsSession(fromUserinfo.res)).toBe(false);

    expect(await accountsIn(B)).toEqual([]);
    expect(await owner.db.select().from(account).where(eq(account.organizationId, B))).toEqual([]);
    expect(await owner.db.select().from(session).where(eq(session.organizationId, B))).toEqual([]);
  });

  it("refuses at B even when A's person already has an account at A, and a token without the claim", async () => {
    expect((await signIn(A, personOf(ZITADEL_A))).location).toBe("/dashboard");
    expect(errorOf((await signIn(B, personOf(ZITADEL_A))).location)).toBe("organization_mismatch");
    expect(errorOf((await signIn(B, personOf(null))).location)).toBe("organization_mismatch");
    expect(await accountsIn(B)).toEqual([]);
    // B's own person signs in at B.
    expect((await signIn(B, personOf(ZITADEL_B, "zitadel-bo"))).location).toBe("/dashboard");
    expect(await accountsIn(B)).toHaveLength(1);
  });

  it("asks for the claim's scope and Zitadel's scope for B's organization", async () => {
    const { authorizationUrl } = await signIn(B, personOf(ZITADEL_B));
    const scopes = authorizationUrl.searchParams.get("scope")?.split(" ");
    expect(scopes).toEqual(expect.arrayContaining(["openid", ORG_CLAIM_SCOPE, `urn:zitadel:iam:org:id:${ZITADEL_B}`]));
    expect(scopes).not.toContain(`urn:zitadel:iam:org:id:${ZITADEL_A}`);
  });
});

describe("provider rows per organization", () => {
  it("shows an organization its own row only, and a secret copied from B's row doesn't open in A", async () => {
    expect(await runAsTenant(A, () => loadOidcProvider(app.db, env, B))).toBeNull();
    const { provider } = await authOf(A);
    expect(provider).toMatchObject({ name: `${A} ID`, requiredOrgClaim: ZITADEL_A, clientSecret: client.clientSecret, source: "organization" });

    const [b] = await owner.db.select({ sealed: oidcProvider.clientSecretSealed }).from(oidcProvider).where(eq(oidcProvider.organizationId, B));
    await owner.db.update(oidcProvider).set({ clientSecretSealed: b.sealed }).where(eq(oidcProvider.organizationId, A));
    await expect(runAsTenant(A, () => loadOidcProvider(app.db, env, A))).rejects.toThrow();
  });

  it("can't write another organization's row", async () => {
    await expect(
      runAsTenant(A, () => app.db.update(oidcProvider).set({ requiredOrgClaim: null }).where(eq(oidcProvider.organizationId, B)).returning()),
    ).resolves.toEqual([]);
    const [b] = await owner.db.select({ claim: oidcProvider.requiredOrgClaim }).from(oidcProvider).where(eq(oidcProvider.organizationId, B));
    expect(b.claim).toBe(ZITADEL_B);
  });

  it("gives the server's OIDC_* provider to `default` only, and a row overrides it", async () => {
    await owner.db.delete(oidcProvider);
    expect(await runAsTenant(A, () => loadOidcProvider(app.db, env, A))).toBeNull();
    expect(await runAsTenant(DEFAULT_ORGANIZATION_ID, () => loadOidcProvider(app.db, env, DEFAULT_ORGANIZATION_ID))).toMatchObject({
      name: "Server ID",
      requiredOrgClaim: null,
      source: "environment",
    });
    await runAsTenant(DEFAULT_ORGANIZATION_ID, () =>
      saveOidcProvider(app.db, env, DEFAULT_ORGANIZATION_ID, { issuer: idp.issuer, ...client, name: "Own ID", oidcOnly: true }),
    );
    expect(await runAsTenant(DEFAULT_ORGANIZATION_ID, () => loadOidcProvider(app.db, env, DEFAULT_ORGANIZATION_ID))).toMatchObject({
      name: "Own ID",
      locked: true,
      source: "organization",
    });
    await owner.db.execute(sql`DELETE FROM oidc_provider WHERE organization_id = ${DEFAULT_ORGANIZATION_ID}`);
  });

  it("refuses a required organization that isn't an id", async () => {
    await expect(
      runAsTenant(A, () => saveOidcProvider(app.db, env, A, { issuer: idp.issuer, ...client, requiredOrgClaim: "1 urn:zitadel:iam:org:project:roles" })),
    ).rejects.toThrow(/id of letters/);
  });
});

describe("what invitations say to sign in with", () => {
  const C = "org_c";
  const inviteFrom = (org: string, server: { OIDC_ONLY: boolean }) =>
    runAsTenant(org, async () => {
      const own = await organizationEnv(app.db, { ...env, ...server });
      const links = { ...own, appUrl: `https://${org}.meet.test` };
      return {
        instance: instanceInvitationEmail(links, { inviterName: "Ada", role: "admin" }, "new@example.com"),
        team: invitationEmail(links, { teamName: "Sales", inviterName: "Ada" }, "new@example.com"),
      };
    });

  beforeEach(async () => {
    vi.stubEnv("MULTI_TENANT", "true");
    resetOidcProviderCache();
    resetInstanceSettingsCache();
    await owner.db.insert(organization).values({ id: C, name: "C", slug: C });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetOidcProviderCache();
    resetInstanceSettingsCache();
  });

  it("names the organization's own provider, OIDC_* for `default` only, and the email link without a provider", async () => {
    const server = { OIDC_ONLY: true };
    const a = await inviteFrom(A, server);
    expect(a.instance.props).toMatchObject({ signInWith: `${A} ID` });
    expect(a.team.props).toMatchObject({ signInWith: `${A} ID` });
    expect((await renderEmail(a.instance)).text).toContain(`Sign in with ${A} ID`);

    const fallback = await inviteFrom(DEFAULT_ORGANIZATION_ID, server);
    expect(fallback.instance.props).toMatchObject({ signInWith: "Server ID" });

    // No provider of its own: OIDC_ONLY can't apply (nobody could sign in), the email link does.
    const c = await inviteFrom(C, server);
    expect(c.instance.props).not.toHaveProperty("signInWith");
    expect(c.team.props).not.toHaveProperty("signInWith");
    const text = (await renderEmail(c.instance)).text;
    expect(text).toContain("Email me a sign-in link");
    expect(text).not.toContain("Server ID");
  });

  it("names the email link when the organization's provider is one choice among others", async () => {
    const a = await inviteFrom(A, { OIDC_ONLY: false });
    expect(a.instance.props).not.toHaveProperty("signInWith");
    expect((await renderEmail(a.instance)).text).toContain("Email me a sign-in link");
  });
});
