import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditEvent, user } from "@/db/schema";
import { confirmTwoFactor, disableTwoFactor, startTwoFactorSetup } from "@/features/account/server/two-factor";
import { invalidateInstanceSettings } from "@/features/instance/server/service";
import { authRequest, clearAuditLog, resetDatabase, testAuth, testDatabase, tokenFromUrl } from "./helpers";

/** ADM-010: sign-ins, refused sign-ins, sign-outs and two-factor changes in the audit log. */

const { db, close } = testDatabase();
afterAll(close);
beforeEach(async () => {
  await resetDatabase(db);
  await clearAuditLog(db);
  invalidateInstanceSettings();
});

const PASSWORD = "correct horse battery";
const UA = "Mozilla/5.0 (audit test)";

const cookiesOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => !c.endsWith("="))
    .join("; ");

function request(path: string, body: unknown, ip: string, cookie?: string) {
  const req = authRequest(path, body, ip);
  req.headers.set("user-agent", UA);
  if (cookie) req.headers.set("cookie", cookie);
  return req;
}

const events = () => db.select().from(auditEvent).orderBy(asc(auditEvent.at), asc(auditEvent.id));
const actions = async () => (await events()).map((e) => e.action);

async function account(email: string) {
  const { auth, sent } = testAuth(db);
  await auth.handler(request("/sign-up/email", { email, password: PASSWORD, name: "Ada Lovelace" }, "203.0.113.10"));
  await db.update(user).set({ emailVerified: true }).where(eq(user.email, email));
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return { auth, sent, userId: row.id };
}

async function signedIn(email: string) {
  const a = await account(email);
  const res = await a.auth.handler(request("/sign-in/email", { email, password: PASSWORD }, "203.0.113.10"));
  const cookie = cookiesOf(res);
  return { ...a, cookie, headers: new Headers({ cookie, "user-agent": UA, "x-forwarded-for": "203.0.113.30, 10.0.0.2" }) };
}

async function enrolled(email: string) {
  const a = await signedIn(email);
  const setup = await startTwoFactorSetup(a.auth, a.headers, PASSWORD);
  const secret = base32.decode(new URL(setup.totpUri).searchParams.get("secret") as string);
  const totp = () => createOTP(secret).totp();
  await confirmTwoFactor(a.auth, a.headers, await totp());
  return { ...a, totp };
}

describe("sign-in events (ADM-010)", () => {
  it("records a password sign-in with the person, the client address and the user agent", async () => {
    const { userId } = await signedIn("ada@example.com");
    const rows = await events();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "auth.sign_in",
      actorId: userId,
      actorLabel: "Ada Lovelace <ada@example.com>",
      targetType: "user",
      targetId: userId,
      ip: "203.0.113.10",
      userAgent: UA,
      data: { method: "password" },
    });
  });

  it("records a refused password with the address tried and the code, never the password", async () => {
    const { auth } = await account("ada@example.com");
    const res = await auth.handler(request("/sign-in/email", { email: "Ada@Example.com", password: "wrong password!" }, "203.0.113.11"));
    expect(res.status).toBe(401);
    const rows = await events();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "auth.sign_in_failed",
      actorId: null,
      targetType: "email",
      targetId: "ada@example.com",
      ip: "203.0.113.11",
      userAgent: UA,
      data: { code: "INVALID_EMAIL_OR_PASSWORD" },
    });
    expect(JSON.stringify(rows[0])).not.toContain("wrong password!");
  });

  it("records an email sign-in link as email_link", async () => {
    const { auth, sent, userId } = await account("ada@example.com");
    await auth.handler(request("/sign-in/magic-link", { email: "ada@example.com" }, "203.0.113.12"));
    const url = sent.filter((m) => m.template === "magic-link").at(-1)!.props.url as string;
    const res = await auth.handler(
      new Request(`http://localhost:3000/api/auth/magic-link/verify?token=${tokenFromUrl(url)}`, { headers: { "x-forwarded-for": "203.0.113.12, 10.0.0.2", "user-agent": UA } }),
    );
    expect(cookiesOf(res)).toContain("session_token");
    expect(await events()).toEqual([expect.objectContaining({ action: "auth.sign_in", actorId: userId, ip: "203.0.113.12", data: { method: "email_link" } })]);
  });

  it("does not record the password step of a two-factor sign-in, but records the code that completes it", async () => {
    const a = await enrolled("ada@example.com");
    await clearAuditLog(db);
    const challenge = await a.auth.handler(request("/sign-in/email", { email: "ada@example.com", password: PASSWORD }, "203.0.113.13"));
    expect(await challenge.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await events()).toEqual([]);
    const verify = await a.auth.handler(request("/two-factor/verify-totp", { code: await a.totp() }, "203.0.113.13", cookiesOf(challenge)));
    expect(verify.status).toBe(200);
    expect(await events()).toEqual([
      expect.objectContaining({ action: "auth.sign_in", actorId: a.userId, ip: "203.0.113.13", userAgent: UA, data: { method: "two_factor" } }),
    ]);
  });
});

describe("wrong two-factor codes at sign-in (ADM-010)", () => {
  const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

  it("records a wrong code after the password as a refused sign-in of that person, never the code", async () => {
    const a = await enrolled("ada@example.com");
    await clearAuditLog(db);
    const challenge = await a.auth.handler(request("/sign-in/email", { email: "ada@example.com", password: PASSWORD }, "203.0.113.16"));
    const bad = wrong(await a.totp());
    const verify = await a.auth.handler(request("/two-factor/verify-totp", { code: bad }, "203.0.113.16", cookiesOf(challenge)));
    expect(verify.status).toBe(401);
    const recorded = await events();
    expect(recorded).toEqual([
      expect.objectContaining({
        action: "auth.sign_in_failed",
        actorId: null,
        targetType: "user",
        targetId: a.userId,
        targetLabel: "ada@example.com",
        ip: "203.0.113.16",
        userAgent: UA,
        data: { method: "two_factor", code: "INVALID_CODE" },
      }),
    ]);
    expect(JSON.stringify(recorded)).not.toContain(bad);
  });

  it("records a wrong backup code the same way", async () => {
    const a = await enrolled("ada@example.com");
    await clearAuditLog(db);
    const challenge = await a.auth.handler(request("/sign-in/email", { email: "ada@example.com", password: PASSWORD }, "203.0.113.17"));
    const verify = await a.auth.handler(request("/two-factor/verify-backup-code", { code: "aaaaa-bbbbb" }, "203.0.113.17", cookiesOf(challenge)));
    expect(verify.status).toBeGreaterThanOrEqual(400);
    expect(await events()).toEqual([
      expect.objectContaining({ action: "auth.sign_in_failed", targetId: a.userId, ip: "203.0.113.17", data: expect.objectContaining({ method: "two_factor" }) }),
    ]);
  });

  it("then records the right code as the sign-in", async () => {
    const a = await enrolled("ada@example.com");
    await clearAuditLog(db);
    const challenge = await a.auth.handler(request("/sign-in/email", { email: "ada@example.com", password: PASSWORD }, "203.0.113.18"));
    const code = await a.totp();
    await a.auth.handler(request("/two-factor/verify-totp", { code: wrong(code) }, "203.0.113.18", cookiesOf(challenge)));
    const verify = await a.auth.handler(request("/two-factor/verify-totp", { code }, "203.0.113.18", cookiesOf(challenge)));
    expect(verify.status).toBe(200);
    expect(await actions()).toEqual(["auth.sign_in_failed", "auth.sign_in"]);
  });

  it("does not record a wrong code while setting two-factor up (no sign-in is under way)", async () => {
    const a = await signedIn("ada@example.com");
    await startTwoFactorSetup(a.auth, a.headers, PASSWORD);
    await clearAuditLog(db);
    await confirmTwoFactor(a.auth, a.headers, "000000").catch(() => undefined);
    expect(await events()).toEqual([]);
  });

  it("does not record a code sent without a sign-in under way", async () => {
    const { auth } = await account("ada@example.com");
    await clearAuditLog(db);
    const res = await auth.handler(request("/two-factor/verify-totp", { code: "000000" }, "203.0.113.19"));
    expect(res.status).toBe(401);
    expect(await events()).toEqual([]);
  });
});

describe("two-factor and sign-out events (ADM-010)", () => {
  it("records turning two-factor on and off, by and for the person", async () => {
    const a = await enrolled("ada@example.com");
    expect(await actions()).toEqual(["auth.sign_in", "auth.two_factor_enabled"]);
    const enabled = (await events())[1];
    expect(enabled).toMatchObject({ actorId: a.userId, actorLabel: "Ada Lovelace <ada@example.com>", targetType: "user", targetId: a.userId, ip: "203.0.113.30", userAgent: UA });
    // Turning it on replaced the session: sign in again (trusted device absent, so with the code).
    const challenge = await a.auth.handler(request("/sign-in/email", { email: "ada@example.com", password: PASSWORD }, "203.0.113.14"));
    const verify = await a.auth.handler(request("/two-factor/verify-totp", { code: await a.totp() }, "203.0.113.14", cookiesOf(challenge)));
    const headers = new Headers({ cookie: cookiesOf(verify), "user-agent": UA, "x-forwarded-for": "203.0.113.31, 10.0.0.2" });
    await clearAuditLog(db);
    await disableTwoFactor(a.auth, headers, PASSWORD);
    expect(await events()).toEqual([expect.objectContaining({ action: "auth.two_factor_disabled", actorId: a.userId, targetId: a.userId, ip: "203.0.113.31" })]);
  });

  it("records signing out", async () => {
    const a = await signedIn("ada@example.com");
    await clearAuditLog(db);
    const res = await a.auth.handler(request("/sign-out", {}, "203.0.113.15", a.cookie));
    expect(res.status).toBe(200);
    expect(await events()).toEqual([
      expect.objectContaining({ action: "auth.sign_out", actorId: a.userId, actorLabel: "Ada Lovelace <ada@example.com>", targetId: a.userId, ip: "203.0.113.15", userAgent: UA }),
    ]);
  });
});
