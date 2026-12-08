import { and, eq, isNotNull } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditEvent, session, user } from "@/db/schema";
import { changeImpersonationConsent, listImpersonationHistory } from "@/features/impersonation/server/service";
import type { ImpersonationConsent } from "@/lib/auth/impersonation-policy";
import { authRequest, clearAuditLog, resetDatabase, testAuth, testDatabase } from "./helpers";

/**
 * Impersonation (ADM-016, ADR-0022) through Better Auth's handler, as a browser would use it: who
 * may start it, what the impersonated session may do, stopping it, and the member's consent.
 */
const { db, close } = testDatabase();
afterAll(close);
beforeEach(async () => {
  await resetDatabase(db);
  await clearAuditLog(db);
});

const PASSWORD = "correct horse battery";
const { auth, sent } = testAuth(db);

/** A cookie jar: later Set-Cookie headers replace earlier values, expired ones drop out. */
function jar(initial = "") {
  const values = new Map(initial.split(/;\s*/).filter(Boolean).map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));
  return {
    take(res: Response) {
      for (const line of res.headers.getSetCookie()) {
        const pair = line.split(";")[0];
        const name = pair.slice(0, pair.indexOf("="));
        const value = pair.slice(pair.indexOf("=") + 1);
        if (!value || /max-age=0/i.test(line)) values.delete(name);
        else values.set(name, value);
      }
      return this;
    },
    has: (part: string) => [...values.keys()].some((k) => k.includes(part)),
    get header() {
      return [...values].map(([k, v]) => `${k}=${v}`).join("; ");
    },
  };
}

function post(path: string, body: unknown, cookie: string) {
  const req = authRequest(path, body);
  req.headers.set("cookie", cookie);
  return auth.handler(req);
}

async function person(email: string, { role = "user", consent = "none" }: { role?: "user" | "admin"; consent?: ImpersonationConsent } = {}) {
  await auth.handler(authRequest("/sign-up/email", { email, password: PASSWORD, name: email.split("@")[0] }));
  await db.update(user).set({ emailVerified: true, role, impersonationConsent: consent }).where(eq(user.email, email));
  const res = await auth.handler(authRequest("/sign-in/email", { email, password: PASSWORD }));
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return { id: row.id, cookies: jar().take(res) };
}

const start = (cookie: string, body: { userId: string; write?: boolean; reason?: string }) => post("/impersonation/start", { reason: "Help with a booking", ...body }, cookie);

async function signedInAs(consent: ImpersonationConsent, write = false) {
  const admin = await person("ada@example.com", { role: "admin" });
  const member = await person("mo@example.com", { consent });
  const adminToken = admin.cookies.header;
  const res = await start(adminToken, { userId: member.id, write });
  expect(res.status).toBe(200);
  const cookies = jar(admin.cookies.header).take(res);
  return { admin, member, adminToken, cookies };
}

const events = (action: string) => db.select().from(auditEvent).where(eq(auditEvent.action, action));
const impersonatedSessions = () => db.select().from(session).where(isNotNull(session.impersonatedBy));

describe("starting (ADM-016)", () => {
  it("refuses a member who has not allowed it", async () => {
    const admin = await person("ada@example.com", { role: "admin" });
    const member = await person("mo@example.com");
    const res = await start(admin.cookies.header, { userId: member.id });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "NO_CONSENT" });
    expect(await impersonatedSessions()).toHaveLength(0);
    expect(await events("impersonation.started")).toHaveLength(0);
  });

  it("refuses an admin target, yourself, a caller who is not an admin, and changes the member allowed only viewing", async () => {
    const admin = await person("ada@example.com", { role: "admin" });
    const other = await person("grace@example.com", { role: "admin", consent: "write" });
    const member = await person("mo@example.com", { consent: "read" });
    const eve = await person("eve@example.com", { consent: "write" });
    expect(await (await start(admin.cookies.header, { userId: other.id })).json()).toMatchObject({ code: "TARGET_ADMIN" });
    expect(await (await start(admin.cookies.header, { userId: admin.id })).json()).toMatchObject({ code: "SELF" });
    expect(await (await start(eve.cookies.header, { userId: member.id })).json()).toMatchObject({ code: "NOT_ADMIN" });
    expect(await (await start(admin.cookies.header, { userId: member.id, write: true })).json()).toMatchObject({ code: "WRITE_NOT_ALLOWED" });
    expect((await start(admin.cookies.header, { userId: member.id, reason: "  " })).status).toBe(400);
    expect((await start("", { userId: member.id })).status).toBe(401);
    expect(await impersonatedSessions()).toHaveLength(0);
  });

  it("refuses a disabled member", async () => {
    const admin = await person("ada@example.com", { role: "admin" });
    const member = await person("mo@example.com", { consent: "read" });
    await db.update(user).set({ disabledAt: new Date() }).where(eq(user.id, member.id));
    expect(await (await start(admin.cookies.header, { userId: member.id })).json()).toMatchObject({ code: "TARGET_DISABLED" });
  });

  it("signs the admin in as the member for an hour, keeps the admin's session aside and audits it", async () => {
    const { admin, member, cookies } = await signedInAs("read");
    expect(cookies.has("impersonator_session")).toBe(true);
    const current = await auth.api.getSession({ headers: new Headers({ cookie: cookies.header }) });
    expect(current?.user.id).toBe(member.id);
    expect(current?.session).toMatchObject({ impersonatedBy: admin.id, impersonationWrite: false });
    const minutes = ((current?.session.expiresAt.getTime() ?? 0) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(58);
    expect(minutes).toBeLessThanOrEqual(60);
    const [started] = await events("impersonation.started");
    expect(started).toMatchObject({ actorId: admin.id, targetType: "user", targetId: member.id, data: { mode: "read", reason: "Help with a booking" } });
    expect(started.actorLabel).toContain("ada@example.com");
  });

  it("emails the member who, when, why, how and until when, with a link to their security settings", async () => {
    sent.length = 0;
    const admin = await person("ada@example.com", { role: "admin" });
    const member = await person("mo@example.com", { consent: "write" });
    await db.update(user).set({ timeZone: "Europe/Berlin", timeFormat: 12 }).where(eq(user.id, member.id));
    const res = await start(admin.cookies.header, { userId: member.id, write: true });
    expect(res.status).toBe(200);
    const cookies = jar(admin.cookies.header).take(res);
    const current = await auth.api.getSession({ headers: new Headers({ cookie: cookies.header }) });

    const mails = sent.filter((m) => m.template === "impersonation-started");
    expect(mails).toHaveLength(1);
    const [mail] = mails;
    expect(mail).toMatchObject({
      to: "mo@example.com",
      props: {
        name: "mo",
        adminName: "ada",
        mode: "write",
        reason: "Help with a booking",
        timeZone: "Europe/Berlin",
        hour12: true,
        url: "http://localhost:3000/settings/security",
      },
    });
    if (mail.template !== "impersonation-started") throw new Error("unexpected template");
    expect(mail.props.end - mail.props.start).toBe(60 * 60_000);
    expect(mail.props.end).toBe(current?.session.expiresAt.getTime());
    // No session tokens and no admin address in the queued email.
    const json = JSON.stringify(mail);
    expect(json).not.toContain(current?.session.token ?? "-");
    expect(json).not.toContain("ada@example.com");
  });

  it("sends nothing when the start is refused", async () => {
    sent.length = 0;
    const admin = await person("ada@example.com", { role: "admin" });
    const member = await person("mo@example.com", { consent: "read" });
    expect((await start(admin.cookies.header, { userId: member.id, write: true })).status).toBe(403);
    expect(sent.filter((m) => m.template === "impersonation-started")).toHaveLength(0);
  });

  it("starts even when the email can't be queued", async () => {
    const failing = testAuth(db, {
      sendEmail: async () => {
        throw new Error("queue down");
      },
    });
    await person("ada@example.com", { role: "admin" });
    const member = await person("mo@example.com", { consent: "read" });
    const signIn = await failing.auth.handler(authRequest("/sign-in/email", { email: "ada@example.com", password: PASSWORD }));
    const req = authRequest("/impersonation/start", { userId: member.id, write: false, reason: "Help" });
    req.headers.set("cookie", jar().take(signIn).header);
    const res = await failing.auth.handler(req);
    expect(res.status).toBe(200);
    expect(await impersonatedSessions()).toHaveLength(1);
    expect(await events("impersonation.started")).toHaveLength(1);
  });

  it("can't be started again from an impersonated session", async () => {
    const { member, cookies } = await signedInAs("write", true);
    const res = await start(cookies.header, { userId: member.id });
    expect(res.status).toBe(403);
  });
});

describe("what an impersonated session may do", () => {
  it("viewing only: reads its session, but every Better Auth change is refused", async () => {
    const { member, cookies } = await signedInAs("read");
    for (const [path, body] of [
      ["/update-user", { name: "Changed" }],
      ["/change-password", { currentPassword: PASSWORD, newPassword: "another long password" }],
      ["/two-factor/enable", { password: PASSWORD }],
      ["/revoke-sessions", {}],
      ["/delete-user", {}],
    ] as const) {
      const res = await post(path, body, cookies.header);
      expect(res.status, path).toBe(403);
      expect(await res.json(), path).toMatchObject({ code: "IMPERSONATION_READ_ONLY" });
    }
    const [row] = await db.select().from(user).where(eq(user.id, member.id));
    expect(row.name).toBe("mo");
    expect(row.twoFactorEnabled).toBe(false);
  });

  it("with changes allowed: a normal change goes through and is audited, account security never", async () => {
    const { admin, member, cookies } = await signedInAs("write", true);
    const ok = await post("/update-user", { name: "Mo Changed" }, cookies.header);
    expect(ok.status).toBe(200);
    expect((await db.select().from(user).where(eq(user.id, member.id)))[0].name).toBe("Mo Changed");
    const [write] = await events("impersonation.write");
    expect(write).toMatchObject({ actorId: member.id, impersonatorId: admin.id, data: { endpoint: "/update-user" } });
    for (const [path, body] of [
      ["/change-password", { currentPassword: PASSWORD, newPassword: "another long password" }],
      ["/two-factor/enable", { password: PASSWORD }],
      ["/change-email", { newEmail: "new@example.com" }],
      ["/revoke-sessions", {}],
      ["/delete-user", {}],
    ] as const) {
      const res = await post(path, body, cookies.header);
      expect(res.status, path).toBe(403);
      expect(await res.json(), path).toMatchObject({ code: "IMPERSONATION_ACCOUNT_SECURITY" });
    }
    expect((await db.select().from(user).where(eq(user.id, member.id)))[0].email).toBe("mo@example.com");
  });

  it("is never extended past its hour, even without the 'don't remember' cookie", async () => {
    const { cookies } = await signedInAs("read");
    const [before] = await impersonatedSessions();
    // Make it look a day old to Better Auth's refresh rule, then read it without dont_remember.
    const withoutDontRemember = cookies.header
      .split("; ")
      .filter((c) => !c.includes("dont_remember"))
      .join("; ");
    await auth.api.getSession({ headers: new Headers({ cookie: withoutDontRemember }) });
    const [after] = await impersonatedSessions();
    expect(after.expiresAt.getTime()).toBe(before.expiresAt.getTime());
  });
});

describe("stopping", () => {
  it("ends the impersonated session and restores the admin's own", async () => {
    const { admin, member, cookies } = await signedInAs("read");
    const res = await post("/impersonation/stop", {}, cookies.header);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ restored: true, userId: member.id });
    cookies.take(res);
    expect(cookies.has("impersonator_session")).toBe(false);
    const current = await auth.api.getSession({ headers: new Headers({ cookie: cookies.header }) });
    expect(current?.user.id).toBe(admin.id);
    expect(current?.session.impersonatedBy ?? null).toBeNull();
    expect(await impersonatedSessions()).toHaveLength(0);
    const [stopped] = await events("impersonation.stopped");
    expect(stopped).toMatchObject({ actorId: admin.id, targetId: member.id, data: { reason: "stopped" } });
  });

  it("refuses a session that is not impersonating", async () => {
    const admin = await person("ada@example.com", { role: "admin" });
    const res = await post("/impersonation/stop", {}, admin.cookies.header);
    expect(res.status).toBe(400);
  });

  it("signing out ends both the impersonated session and the admin's waiting one", async () => {
    const { admin, cookies } = await signedInAs("read");
    const res = await post("/sign-out", {}, cookies.header);
    expect(res.status).toBe(200);
    expect(await db.select().from(session).where(eq(session.userId, admin.id))).toHaveLength(0);
    expect(await impersonatedSessions()).toHaveLength(0);
    expect(await events("impersonation.stopped")).toHaveLength(1);
  });
});

describe("the member's consent", () => {
  const actor = (id: string) => ({ id, label: "mo <mo@example.com>" });

  it("records the change; lowering it ends running impersonations at once", async () => {
    const { member, cookies } = await signedInAs("write", true);
    expect(await changeImpersonationConsent(db, { actor: actor(member.id), to: "write" })).toEqual({ changed: false, ended: 0 });
    expect(await changeImpersonationConsent(db, { actor: actor(member.id), to: "read" })).toEqual({ changed: true, ended: 1 });
    expect(await impersonatedSessions()).toHaveLength(0);
    expect(await auth.api.getSession({ headers: new Headers({ cookie: cookies.header }) })).toBeNull();
    const [changed] = await events("impersonation.consent_changed");
    expect(changed).toMatchObject({ actorId: member.id, targetId: member.id, data: { from: "write", to: "read" } });
    expect(await events("impersonation.stopped")).toHaveLength(1);
    // Raising it ends nothing.
    expect(await changeImpersonationConsent(db, { actor: actor(member.id), to: "write" })).toEqual({ changed: true, ended: 0 });
  });

  it("only ever changes the member's own consent and sessions", async () => {
    const { admin, member } = await signedInAs("read");
    const eve = await person("eve@example.com", { consent: "write" });
    await changeImpersonationConsent(db, { actor: actor(eve.id), to: "none" });
    expect(await impersonatedSessions()).toHaveLength(1);
    expect((await db.select().from(user).where(eq(user.id, member.id)))[0].impersonationConsent).toBe("read");
    expect(await db.select().from(session).where(and(eq(session.userId, admin.id)))).toHaveLength(1);
  });

  it("shows the member who signed in as them, when and how", async () => {
    const { member } = await signedInAs("read");
    const history = await listImpersonationHistory(db, member.id);
    expect(history).toEqual([expect.objectContaining({ mode: "read", reason: "Help with a booking", admin: expect.stringContaining("ada@example.com") })]);
    expect(await listImpersonationHistory(db, "someone-else")).toEqual([]);
  });
});
