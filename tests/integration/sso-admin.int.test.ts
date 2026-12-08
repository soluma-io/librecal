import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { account, auditEvent, ssoProvider, user } from "@/db/schema";
import { providerInputSchema, type ProviderDraft } from "@/features/sso/schemas";
import { findSamlProviderForDomain, hasSamlProvider } from "@/features/sso/server/lookup";
import { addSsoProvider, listSsoProviders, newSamlProviderId, removeSsoProvider, SsoError, updateSsoProvider } from "@/features/sso/server/service";
import { createTestIdp } from "./fakes/saml-idp";
import { selfSignedCertificate } from "./fakes/x509";
import { clearAuditLog, resetDatabase, testDatabase } from "./helpers";

/** Single sign-on providers are an instance admin's business only (AUTH-007, ADR-0020). */

const { db, close } = testDatabase();
afterAll(close);

const APP_URL = "https://cal.test";
const ADMIN = { id: "ada", role: "admin", name: "Ada Admin", email: "ada@example.com" };
const MEMBER = { id: "mel", role: "user", name: "Mel Member", email: "mel@example.com" };
let signedIn: typeof ADMIN | typeof MEMBER = ADMIN;

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("@/lib/auth/session", () => ({ requireAdminAction: async () => (signedIn.role === "admin" ? signedIn : null) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.7", "user-agent": "Test browser" }) }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL, TRUSTED_PROXIES: [] }) }));

const { removeSsoProviderAction, saveSsoProviderAction } = await import("@/features/sso/server/actions");

const NOW = new Date("2026-12-01T09:00:00Z");
const options = { appUrl: APP_URL, now: NOW };
const idp = createTestIdp("https://idp.example.test/metadata", "https://idp.example.test/sso");
const input = (draft: Partial<ProviderDraft> = {}) =>
  providerInputSchema.parse({ name: "Example IdP", domains: "example.com", source: "metadata", metadataXml: idp.metadataXml, ...draft });
const manual = (draft: Partial<ProviderDraft> = {}) =>
  input({ source: "manual", metadataXml: "", entityId: "https://manual.example.test", ssoUrl: "https://manual.example.test/sso", certificate: idp.keys.certificate, ...draft });

const form = (payload: unknown) => {
  const data = new FormData();
  data.set("payload", JSON.stringify(payload));
  return data;
};
const idle = { status: "idle" as const };

beforeEach(async () => {
  await resetDatabase(db);
  await clearAuditLog(db);
  await db.insert(user).values([
    { id: ADMIN.id, name: ADMIN.name, email: ADMIN.email, role: "admin" },
    { id: MEMBER.id, name: MEMBER.name, email: MEMBER.email },
  ]);
  signedIn = ADMIN;
});

describe("SSO provider service", () => {
  it("adds a provider from metadata, shows the values for the identity provider, and audits it", async () => {
    expect(await hasSamlProvider(db)).toBe(false);
    const id = await addSsoProvider(db, ADMIN, input({ domains: "Example.com, @example.org" }), { ...options, ip: "198.51.100.7" });
    expect(id).toMatch(/^saml-[a-f0-9]{12}$/);
    expect(await hasSamlProvider(db)).toBe(true);

    const [view] = await listSsoProviders(db, ADMIN, APP_URL);
    expect(view).toMatchObject({
      providerId: id,
      name: "Example IdP",
      domains: ["example.com", "example.org"],
      createdAt: NOW,
      source: "metadata",
      idp: { entityId: idp.entityId, ssoUrl: idp.ssoUrl },
      sp: {
        entityId: `${APP_URL}/api/auth/sso/saml2/sp/metadata?providerId=${id}`,
        acsUrl: `${APP_URL}/api/auth/sso/saml2/sp/acs/${id}`,
        metadataUrl: `${APP_URL}/api/auth/sso/saml2/sp/metadata?providerId=${id}`,
      },
    });
    expect(view.idp.certificates).toHaveLength(1);

    const [event] = await db.select().from(auditEvent);
    expect(event).toMatchObject({
      action: "sso.provider_added",
      actorId: ADMIN.id,
      targetType: "sso_provider",
      targetId: id,
      targetLabel: "Example IdP",
      ip: "198.51.100.7",
      data: { domains: ["example.com", "example.org"], idpEntityId: idp.entityId, source: "metadata" },
    });
  });

  it("adds a provider from entity ID, sign-in URL and certificate", async () => {
    const id = await addSsoProvider(db, ADMIN, manual(), options);
    const [row] = await db.select().from(ssoProvider).where(eq(ssoProvider.providerId, id));
    expect(JSON.parse(row.samlConfig ?? "{}")).toMatchObject({
      issuer: `${APP_URL}/api/auth/sso/saml2/sp/metadata?providerId=${id}`,
      entryPoint: "https://manual.example.test/sso",
      idpMetadata: { entityID: "https://manual.example.test" },
      wantAssertionsSigned: false,
    });
    expect((await listSsoProviders(db, ADMIN, APP_URL))[0]).toMatchObject({ source: "manual", idp: { entityId: "https://manual.example.test" } });
  });

  it("refuses identity providers that can't sign anyone in", async () => {
    const refused = async (value: ReturnType<typeof input>) => {
      const error = await addSsoProvider(db, ADMIN, value, options).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SsoError);
      return { code: (error as SsoError).code, field: (error as SsoError).field };
    };
    expect(await refused(input({ metadataXml: "<html>not metadata</html>" }))).toEqual({ code: "INVALID_IDP", field: "metadataXml" });
    expect(await refused(input({ metadataXml: idp.metadataXml.replace(/<md:KeyDescriptor[\s\S]*?<\/md:KeyDescriptor>/, "") }))).toEqual({ code: "INVALID_IDP", field: "metadataXml" });
    expect(await refused(input({ metadataXml: idp.metadataXml.replace("HTTP-Redirect", "HTTP-POST") }))).toEqual({ code: "INVALID_IDP", field: "metadataXml" });
    expect(await refused(manual({ certificate: "-----BEGIN CERTIFICATE-----\nnope\n-----END CERTIFICATE-----" }))).toEqual({ code: "INVALID_IDP", field: "certificate" });
    expect(await db.select().from(ssoProvider)).toEqual([]);
  });

  it("accepts metadata that asks for signed requests for the whole server, as Keycloak's realm metadata does", async () => {
    const id = await addSsoProvider(db, ADMIN, input({ metadataXml: idp.metadataXml.replace('WantAuthnRequestsSigned="false"', 'WantAuthnRequestsSigned="true"') }), options);
    const [view] = await listSsoProviders(db, ADMIN, APP_URL);
    expect(view).toMatchObject({ providerId: id, source: "metadata", idp: { entityId: idp.entityId } });
    expect(view.metadataXml).toContain('WantAuthnRequestsSigned="false"');
  });

  it("keeps the IdP-initiated switch, shows it, and audits its change", async () => {
    const id = await addSsoProvider(db, ADMIN, input(), options);
    expect((await listSsoProviders(db, ADMIN, APP_URL))[0].idpInitiated).toBe(false);
    await updateSsoProvider(db, ADMIN, id, input({ idpInitiated: true }), options);
    expect((await listSsoProviders(db, ADMIN, APP_URL))[0].idpInitiated).toBe(true);
    const events = await db.select().from(auditEvent).where(eq(auditEvent.action, "sso.provider_updated"));
    expect(events.map((e) => e.data)).toEqual([expect.objectContaining({ changed: ["idpInitiated"], idpInitiated: true })]);
  });

  it("validates the form: domains, and either metadata or all three manual fields", () => {
    const issues = (draft: Partial<ProviderDraft>) => {
      const result = providerInputSchema.safeParse({ name: "X", domains: "example.com", source: "manual", ...draft });
      return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
    };
    expect(issues({ domains: "" })).toContain("domains");
    expect(issues({ domains: "https://example.com" })).toContain("domains");
    expect(issues({})).toEqual(expect.arrayContaining(["entityId", "ssoUrl", "certificate"]));
    expect(issues({ entityId: "x", ssoUrl: "javascript:alert(1)", certificate: "c" })).toEqual(["ssoUrl"]);
    expect(issues({ source: "metadata" })).toEqual(["metadataXml"]);
    expect(issues({ source: "metadata", metadataXml: "x".repeat(100 * 1024 + 1) })).toEqual(["metadataXml"]);
  });

  it("refuses a domain another provider already signs in, including sub- and parent domains", async () => {
    const first = await addSsoProvider(db, ADMIN, input({ domains: "example.com" }), options);
    for (const domains of ["example.com", "eu.example.com", "com.example.com, other.test"]) {
      await expect(addSsoProvider(db, ADMIN, input({ domains }), options)).rejects.toMatchObject({ code: "DOMAIN_TAKEN", field: "domains" });
    }
    const second = await addSsoProvider(db, ADMIN, manual({ domains: "example.org" }), options);
    await expect(updateSsoProvider(db, ADMIN, second, manual({ domains: "example.org, sub.example.com" }), options)).rejects.toMatchObject({ code: "DOMAIN_TAKEN" });
    // Its own domains don't conflict with themselves.
    await updateSsoProvider(db, ADMIN, first, input({ domains: "example.com, example.net" }), options);
    expect(await findSamlProviderForDomain(db, "eu.example.com")).toBe(first);
    expect(await findSamlProviderForDomain(db, "example.org")).toBe(second);
    expect(await findSamlProviderForDomain(db, "example.co")).toBeNull();
  });

  it("updates name, domains and certificate, but keeps the entity ID while accounts are linked", async () => {
    const id = await addSsoProvider(db, ADMIN, manual(), options);
    await clearAuditLog(db);
    const rotated = selfSignedCertificate("Rotated");
    await updateSsoProvider(db, ADMIN, id, manual({ name: "Renamed", domains: "example.com example.net", certificate: rotated.certificate }), options);
    const [view] = await listSsoProviders(db, ADMIN, APP_URL);
    expect(view).toMatchObject({ name: "Renamed", domains: ["example.com", "example.net"], createdAt: NOW });
    expect(view.certificate).toContain("BEGIN CERTIFICATE");
    const [event] = await db.select().from(auditEvent);
    expect(event).toMatchObject({ action: "sso.provider_updated", targetId: id, data: { changed: ["name", "domains", "identityProvider"] } });

    await db.insert(account).values({ id: "link", userId: MEMBER.id, providerId: id, accountId: "mel-1", createdAt: NOW, updatedAt: NOW });
    await expect(updateSsoProvider(db, ADMIN, id, manual({ entityId: "https://another.example.test" }), options)).rejects.toMatchObject({ code: "ENTITY_ID_LOCKED" });
    await expect(updateSsoProvider(db, ADMIN, "saml-000000000000", manual(), options)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("removes a provider with its account links, keeps the accounts, and audits it", async () => {
    const id = await addSsoProvider(db, ADMIN, input(), options);
    await db.insert(account).values({ id: "link", userId: MEMBER.id, providerId: id, accountId: "mel-1", createdAt: NOW, updatedAt: NOW });
    await clearAuditLog(db);
    await removeSsoProvider(db, ADMIN, id);
    expect(await db.select().from(ssoProvider)).toEqual([]);
    expect(await db.select().from(account)).toEqual([]);
    expect(await db.select({ id: user.id }).from(user).where(eq(user.id, MEMBER.id))).toHaveLength(1);
    const [event] = await db.select().from(auditEvent);
    expect(event).toMatchObject({ action: "sso.provider_removed", targetId: id, data: { domains: ["example.com"], unlinkedAccounts: 1 } });
  });

  it("refuses members everything", async () => {
    const id = await addSsoProvider(db, ADMIN, input(), options);
    await clearAuditLog(db);
    await expect(listSsoProviders(db, MEMBER, APP_URL)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(addSsoProvider(db, MEMBER, input({ domains: "example.org" }), options)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateSsoProvider(db, MEMBER, id, input({ name: "Mine" }), options)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(removeSsoProvider(db, MEMBER, id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await db.select({ name: ssoProvider.name }).from(ssoProvider)).toEqual([{ name: "Example IdP" }]);
    expect(await db.select().from(auditEvent)).toEqual([]);
  });
});

describe("SSO provider actions", () => {
  const base = { name: "Example IdP", domains: "example.com", source: "metadata", metadataXml: idp.metadataXml };
  let draft = { ...base, providerId: "", isNew: true };
  beforeEach(() => {
    draft = { ...base, providerId: newSamlProviderId(), isNew: true };
  });

  it("lets an admin add, change and remove a provider, with the request's address in the audit log", async () => {
    const providerId = draft.providerId;
    expect(await saveSsoProviderAction(idle, form(draft))).toMatchObject({ status: "success", providerId });
    expect(await saveSsoProviderAction(idle, form(draft))).toMatchObject({ status: "error", message: "This provider has been saved already. Reload the page." });
    expect((await db.select().from(auditEvent))[0]).toMatchObject({ action: "sso.provider_added", ip: "198.51.100.7", userAgent: "Test browser" });

    expect(await saveSsoProviderAction(idle, form({ ...draft, isNew: false, name: "Renamed" }))).toMatchObject({ status: "success", providerId });
    expect((await listSsoProviders(db, ADMIN, APP_URL))[0].name).toBe("Renamed");

    const removal = new FormData();
    removal.set("providerId", providerId);
    expect(await removeSsoProviderAction(idle, removal)).toMatchObject({ status: "success" });
    expect(await hasSamlProvider(db)).toBe(false);
  });

  it("reports field errors from validation and from the service", async () => {
    expect(await saveSsoProviderAction(idle, form({ ...draft, domains: "" }))).toMatchObject({ status: "error", fieldErrors: { domains: expect.any(String) } });
    await saveSsoProviderAction(idle, form(draft));
    const another = { ...draft, providerId: newSamlProviderId() };
    expect(await saveSsoProviderAction(idle, form(another))).toMatchObject({ status: "error", fieldErrors: { domains: "Another provider already signs in example.com" } });
    expect(await saveSsoProviderAction(idle, form({ ...another, domains: "example.org", metadataXml: "<x/>" }))).toMatchObject({
      status: "error",
      fieldErrors: { metadataXml: expect.any(String) },
    });
  });

  it("refuses a member", async () => {
    const providerId = await addSsoProvider(db, ADMIN, input(), options);
    await clearAuditLog(db);
    signedIn = MEMBER;
    const forbidden = { status: "error", message: "Only instance administrators can change single sign-on." };
    expect(await saveSsoProviderAction(idle, form({ ...draft, domains: "example.org" }))).toEqual(forbidden);
    expect(await saveSsoProviderAction(idle, form({ ...draft, providerId, isNew: false, name: "Mine" }))).toEqual(forbidden);
    const removal = new FormData();
    removal.set("providerId", providerId);
    expect(await removeSsoProviderAction(idle, removal)).toEqual(forbidden);
    expect(await db.select({ name: ssoProvider.name }).from(ssoProvider)).toEqual([{ name: "Example IdP" }]);
    expect(await db.select().from(auditEvent)).toEqual([]);
  });
});
