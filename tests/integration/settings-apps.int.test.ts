import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eventType, eventTypeHost, membership, team, user, webhook } from "@/db/schema";
import { installApp, revokeApp } from "@/features/apps/server/service";
import { addressHost, settingsApps, webhooksReachingPerson } from "@/features/settings/server/apps";
import { resetApiRates } from "@/lib/api/auth";
import { eq } from "drizzle-orm";
import { testDatabase } from "./helpers";
import { NOW, world } from "./team-fixtures";

/** Settings > Apps: the apps that may act for a person, and the webhooks whose scope covers their bookings. */

const { db, close } = testDatabase();
afterAll(close);

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "test-secret-test-secret-test-secret-00", CAPTCHA: "none", JITSI_BASE_URL: "https://meet.jit.si", meetingServer: null }),
}));

const me = await import("@/app/api/v1/me/route");

let teamId = "";
let mailSecret = "";

async function addEventType(id: string, ownerUserId: string, extra: Partial<typeof eventType.$inferInsert> = {}) {
  await db.insert(eventType).values({ id, ownerUserId, title: id, slug: id, durationMinutes: 30, ...extra });
}

async function addWebhook(id: string, url: string, scope: Partial<typeof webhook.$inferInsert>, active = true) {
  await db.insert(webhook).values({ id, ownerUserId: "ada", url, encryptedSecret: "sealed-secret", triggers: ["FORM_SUBMITTED", "BOOKING_CREATED"], active, ...scope });
}

beforeAll(async () => {
  // "ada", "bob", "cy" and "dee" are in team "acme"; "eve" is an outsider.
  teamId = await world(db);
  await db.update(user).set({ role: "admin" }).where(eq(user.id, "ada"));
  await db.insert(team).values({ id: "other", name: "Other", slug: "other" });
  await db.insert(membership).values({ teamId: "other", userId: "eve", role: "member" });
  // cy is in "Solo" but hosts nothing there: none of cy's bookings reach its webhooks.
  await db.insert(team).values({ id: "solo", name: "Solo", slug: "solo" });
  await db.insert(membership).values({ teamId: "solo", userId: "cy", role: "member" });

  await addEventType("cy-intro", "cy");
  await addEventType("acme-sales", "ada", { teamId, title: "Sales", schedulingType: "round_robin" });
  await db.insert(eventTypeHost).values({ eventTypeId: "acme-sales", userId: "cy" });
  await addEventType("acme-support", "ada", { teamId, title: "Support", schedulingType: "round_robin" });
  await db.insert(eventTypeHost).values({ eventTypeId: "acme-support", userId: "dee" });
  await addEventType("acme-all", "ada", { teamId, title: "All hands", schedulingType: "collective", assignAllTeamMembers: true });
  await addEventType("acme-template", "ada", { teamId, title: "Onboarding", schedulingType: "managed" });
  await addEventType("cy-onboarding", "cy", { parentId: "acme-template", title: "Onboarding" });
  await addEventType("eve-chat", "eve");

  // What covers cy's bookings.
  await addWebhook("org", "https://hooks.example.org/all?token=abc", { instanceWide: true });
  await addWebhook("cy-own", "https://user:pass@crm.example.com:8443/in/cy", { ownerUserId: "cy" });
  await addWebhook("acme", "https://acme.example.net/team", { teamId });
  await addWebhook("cy-intro", "https://intro.example.com/x", { eventTypeId: "cy-intro" });
  await addWebhook("sales", "https://sales.example.com/x", { eventTypeId: "acme-sales" });
  await addWebhook("all", "https://all.example.com/x", { eventTypeId: "acme-all" });
  await addWebhook("template", "https://onboarding.example.com/x", { eventTypeId: "acme-template" });
  // What does not.
  await addWebhook("org-paused", "https://paused.example.org/x", { instanceWide: true }, false);
  await addWebhook("org-forms", "https://forms.example.org/x", { instanceWide: true, triggers: ["FORM_SUBMITTED"] });
  await addWebhook("solo", "https://solo.example.com/x", { teamId: "solo" });
  await addWebhook("dee-own", "https://dee.example.com/x", { ownerUserId: "dee" });
  await addWebhook("other", "https://other.example.com/x", { teamId: "other" });
  await addWebhook("support", "https://support.example.com/x", { eventTypeId: "acme-support" });
  await addWebhook("eve-chat", "https://eve.example.com/x", { eventTypeId: "eve-chat" });

  ({ secret: mailSecret } = await installApp(db, { name: "Soluma Mail", scopes: ["profile:read", "bookings:read"], createdBy: "ada", now: NOW }));
  await installApp(db, { name: "Agenda", scopes: ["slots:read"], createdBy: "ada", now: NOW });
  const gone = await installApp(db, { name: "Retired", scopes: ["profile:read"], createdBy: "ada", now: NOW });
  await revokeApp(db, gone.app.id, NOW);
});

describe("a member's Settings > Apps", () => {
  it("lists every installed app that works, with when it last acted for them", async () => {
    resetApiRates();
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    try {
      const res = await me.GET(new Request("https://cal.test/api/v1/me", { headers: { authorization: `Bearer ${mailSecret}`, "librecal-act-as": "cy@example.com" } }));
      expect(res.status).toBe(200);
    } finally {
      vi.useRealTimers();
    }

    const { apps } = await settingsApps(db, "cy");
    expect(apps.map((a) => [a.name, a.scopes, a.lastUsedAt?.getTime() ?? null])).toEqual([
      ["Agenda", ["slots:read"], null],
      ["Soluma Mail", ["profile:read", "bookings:read"], NOW],
    ]);
    // Its use for cy is not its use for dee.
    const forDee = await settingsApps(db, "dee");
    expect(forDee.apps.find((a) => a.name === "Soluma Mail")?.lastUsedAt).toBeNull();
  });

  it("lists the active webhooks whose scope covers their bookings, by scope and address host", async () => {
    const { webhooks } = await settingsApps(db, "cy");
    expect(webhooks.map((w) => [w.id, w.scope, w.host])).toEqual([
      ["org", { kind: "organization" }, "hooks.example.org"],
      ["cy-own", { kind: "person" }, "crm.example.com:8443"],
      ["acme", { kind: "team", name: "Acme" }, "acme.example.net"],
      ["all", { kind: "eventType", title: "All hands" }, "all.example.com"],
      ["cy-intro", { kind: "eventType", title: "cy-intro" }, "intro.example.com"],
      ["template", { kind: "eventType", title: "Onboarding" }, "onboarding.example.com"],
      ["sales", { kind: "eventType", title: "Sales" }, "sales.example.com"],
    ]);
  });

  it("never carries an address's path, query, credentials or the signing secret", async () => {
    const shown = JSON.stringify(await settingsApps(db, "cy"));
    for (const leak of ["/in/cy", "token=abc", "user:pass", "pass@", "sealed-secret", "https://"]) expect(shown).not.toContain(leak);
  });

  it("shows another person only what covers theirs", async () => {
    expect((await webhooksReachingPerson(db, "dee")).map((w) => w.id)).toEqual(["org", "dee-own", "acme", "all", "support"]);
    // eve is in "Other" but her only event type is personal: none of her bookings reach Other's webhook.
    expect((await webhooksReachingPerson(db, "eve")).map((w) => w.id)).toEqual(["org", "eve-chat"]);
  });
});

describe("address host", () => {
  it("keeps the host and port only", () => {
    expect(addressHost("https://a:b@hooks.example.com:8080/x/y?z=1#f")).toBe("hooks.example.com:8080");
    expect(addressHost("not a url/with/path?q")).toBe("not a url");
    expect(addressHost("ftp://who@odd/path")).toBe("odd");
  });
});
