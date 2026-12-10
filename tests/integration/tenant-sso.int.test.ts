import { generateKeyPairSync } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@/db/client";
import { delegationCredential, organization, ssoProvider, user } from "@/db/schema";
import { createTenantDatabase, runAsTenant } from "@/db/tenant";
import { needsProvisioning, peopleInDomain } from "@/features/delegation/server/provision";
import { addDelegation, type DelegationActor, type DelegationDeps, listDelegations } from "@/features/delegation/server/service";
import { providerInputSchema } from "@/features/sso/schemas";
import { findSamlProviderForDomain, samlProviderDomains } from "@/features/sso/server/lookup";
import { addSsoProvider, DOMAIN_LOCK, listSsoProviders, removeSsoProvider, SsoError } from "@/features/sso/server/service";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { parseEnv } from "@/lib/env";
import { createTestIdp } from "./fakes/saml-idp";
import { resetDatabase, testDatabase } from "./helpers";
import { appRoleUrl, createAppRole, pgError, removeOtherOrganizations } from "./tenant-helpers";

/**
 * SAML providers and delegations per organization (ADR-0023, Stage 4). Two organizations claim the
 * same email domain: each signs it in through its own provider and connects its own people's
 * calendars, and one's admin changes never wait on the other's. The app connection is the app role
 * under row-level security, as on a server with MULTI_TENANT=true.
 */

const A = "org_a";
const B = "org_b";
const NOW = new Date("2026-12-10T09:00:00Z");

const env = parseEnv({
  DATABASE_URL: "postgres://x@localhost/x",
  APP_URL: "https://meet.test",
  AUTH_SECRET: "x".repeat(32),
  ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
  SMTP_HOST: "localhost",
  SMTP_FROM: "t@x.test",
});

let owner: ReturnType<typeof testDatabase>;
let app: { db: Database; close: () => Promise<void> };

const adminOf = (org: string) => ({ id: `${org}_admin`, role: "admin" as const, name: `Admin ${org}`, email: `admin@${org}.test` });
const idpOf = (org: string) => createTestIdp(`https://idp.${org}.test/metadata`, `https://idp.${org}.test/sso`);
const input = (org: string, domains = "example.com") => providerInputSchema.parse({ name: `${org} IdP`, domains, source: "metadata", metadataXml: idpOf(org).metadataXml });
const addProvider = (org: string, domains?: string) =>
  runAsTenant(org, () => addSsoProvider(app.db, adminOf(org), input(org, domains), { appUrl: `https://${org}.meet.test`, now: NOW }));

beforeAll(async () => {
  owner = testDatabase();
  await createAppRole(owner.db);
  app = createTenantDatabase(appRoleUrl(owner.url), 3);
});

afterAll(async () => {
  await resetDatabase(owner.db);
  await removeOtherOrganizations(owner.db);
  await app.close();
  await owner.close();
});

beforeEach(async () => {
  await resetDatabase(owner.db);
  await removeOtherOrganizations(owner.db);
  for (const org of [A, B]) {
    await owner.db.insert(organization).values({ id: org, name: org.toUpperCase(), slug: org });
    const admin = adminOf(org);
    await owner.db.insert(user).values([
      { ...admin, organizationId: org, emailVerified: true },
      // The same person's address in both organizations.
      { id: `${org}_ada`, organizationId: org, name: "Ada", email: "ada@example.com", emailVerified: true },
    ]);
  }
});

describe("SAML providers per organization", () => {
  it("lets each organization claim the same domain, and signs it in through its own provider", async () => {
    const a = await addProvider(A);
    const b = await addProvider(B);
    expect(await runAsTenant(A, () => findSamlProviderForDomain(app.db, "example.com"))).toBe(a);
    expect(await runAsTenant(B, () => findSamlProviderForDomain(app.db, "example.com"))).toBe(b);
    // The sign-in path finds A's provider at B's host nowhere.
    expect(await runAsTenant(B, () => samlProviderDomains(app.db, a))).toBeNull();

    const listed = await runAsTenant(A, () => listSsoProviders(app.db, adminOf(A), `https://${A}.meet.test`));
    expect(listed.map((p) => p.providerId)).toEqual([a]);
    // Its service provider values are on its own host.
    expect(listed[0].sp.entityId).toBe(`https://${A}.meet.test/api/auth/sso/saml2/sp/metadata?providerId=${a}`);
  });

  it("still refuses an overlapping domain inside one organization", async () => {
    await addProvider(A, "example.com");
    await expect(addProvider(A, "sub.example.com, example.com")).rejects.toBeInstanceOf(SsoError);
  });

  it("can't remove another organization's provider", async () => {
    const b = await addProvider(B);
    await expect(runAsTenant(A, () => removeSsoProvider(app.db, adminOf(A), b))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await owner.db.$count(ssoProvider, eq(ssoProvider.providerId, b))).toBe(1);
  });

  it("locks domain changes per organization: B's admin never waits on A's", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    // A's admin holds A's lock (a slow save in progress).
    const holder = runAsTenant(A, () =>
      app.db.transaction(async (tx) => {
        await tx.execute(DOMAIN_LOCK);
        locked();
        await held;
      }),
    );
    await isLocked;
    const timeout = (ms: number) => new Promise<"waiting">((resolve) => setTimeout(() => resolve("waiting"), ms));
    try {
      expect(await Promise.race([addProvider(B).then(() => "saved" as const), timeout(5000)])).toBe("saved");
      const second = addProvider(A, "example.org");
      expect(await Promise.race([second.then(() => "saved" as const), timeout(500)])).toBe("waiting");
      release();
      await holder;
      await expect(second).resolves.toMatch(/^saml-/);
    } finally {
      release();
      await holder;
    }
  });

  it("keeps the plugin's organization column empty (the provider's organization is its row's)", async () => {
    const a = await addProvider(A);
    const refused = await pgError(owner.db.update(ssoProvider).set({ ssoOrganizationId: "org_b" }).where(eq(ssoProvider.providerId, a)));
    expect(refused).toMatchObject({ code: "23514", constraint: "sso_provider_sso_organization_id_unused" });
  });
});

describe("delegation per organization (INT-020)", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const keyJson = JSON.stringify({
    type: "service_account",
    project_id: "example-project",
    private_key_id: "k1",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    client_email: "meetpad@example-project.iam.gserviceaccount.com",
    client_id: "1234",
  });
  const deps = (): DelegationDeps => ({
    integrations: { db: app.db, env, cipher: cipherFromEnv(env), fetchFor: () => fetch, now: () => NOW.getTime(), onCredentialInvalid: async () => {} },
    enqueue: async () => {},
  });
  const actor = (org: string): DelegationActor => ({ ...adminOf(org) });

  it("lets each organization delegate the same domain, and connects only its own people", async () => {
    // B delegates example.com; A doesn't: A's Ada is not B's to connect.
    const b = await runAsTenant(B, () => addDelegation(deps(), actor(B), { provider: "google", domain: "example.com", keyJson }));
    expect(await runAsTenant(B, () => needsProvisioning(app.db, `${B}_ada`))).toBe(true);
    expect(await runAsTenant(A, () => needsProvisioning(app.db, `${A}_ada`))).toBe(false);
    expect(await runAsTenant(B, () => peopleInDomain(app.db, "example.com"))).toEqual([`${B}_ada`]);

    // A delegates the same domain (no clash with B's), and sees its own only.
    const a = await runAsTenant(A, () => addDelegation(deps(), actor(A), { provider: "google", domain: "example.com", keyJson }));
    expect((await runAsTenant(A, () => listDelegations(app.db, actor(A)))).map((d) => d.id)).toEqual([a]);
    expect((await runAsTenant(B, () => listDelegations(app.db, actor(B)))).map((d) => d.id)).toEqual([b]);
    expect(await runAsTenant(A, () => needsProvisioning(app.db, `${A}_ada`))).toBe(true);
    const rows = await owner.db.select({ id: delegationCredential.id, org: delegationCredential.organizationId }).from(delegationCredential);
    expect(rows).toEqual(expect.arrayContaining([{ id: a, org: A }, { id: b, org: B }]));
  });
});
