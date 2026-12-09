import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { instanceSettings, session, twoFactor, user, verification } from "@/db/schema";
import {
  confirmTwoFactor,
  disableTwoFactor,
  hasPassword,
  mustSetUpTwoFactor,
  regenerateBackupCodes,
  resetTwoFactor,
  resetTwoFactorByEmail,
  startTwoFactorSetup,
} from "@/features/account/server/two-factor";
import { invalidateInstanceSettings } from "@/features/instance/server/service";
import { authRequest, resetDatabase, TEST_ORGANIZATION, testAuth, testDatabase, tokenFromUrl } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);
beforeEach(async () => {
  await resetDatabase(db);
  invalidateInstanceSettings();
});

/** Administration > Users > Security, "Require two-factor" (the settings cache is cleared like a save does). */
async function requireTwoFactorOn() {
  await db.insert(instanceSettings).values({ id: 1, requireTwoFactor: true }).onConflictDoUpdate({ target: [instanceSettings.organizationId, instanceSettings.id], set: { requireTwoFactor: true } });
  invalidateInstanceSettings();
}

const PASSWORD = "correct horse battery";

const cookiesOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => !c.endsWith("="))
    .join("; ");

function post(path: string, body: unknown, cookie: string, ip: string) {
  const req = authRequest(path, body, ip);
  req.headers.set("cookie", cookie);
  return req;
}

async function account(email: string, ip: string) {
  const { auth } = testAuth(db);
  await auth.handler(authRequest("/sign-up/email", { email, password: PASSWORD, name: email }, ip));
  await db.update(user).set({ emailVerified: true }).where(eq(user.email, email));
  const res = await auth.handler(authRequest("/sign-in/email", { email, password: PASSWORD }, ip));
  const cookie = cookiesOf(res);
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return { auth, cookie, userId: row.id, headers: new Headers({ cookie }) };
}

async function enrolled(email: string, ip: string) {
  const a = await account(email, ip);
  const setup = await startTwoFactorSetup(a.auth, a.headers, PASSWORD);
  const secret = base32.decode(new URL(setup.totpUri).searchParams.get("secret") as string);
  const totp = () => createOTP(secret).totp();
  await confirmTwoFactor(a.auth, a.headers, await totp());
  return { ...a, setup, totp };
}

const signIn = (auth: ReturnType<typeof testAuth>["auth"], email: string, ip: string) =>
  auth.handler(authRequest("/sign-in/email", { email, password: PASSWORD }, ip));

describe("two-factor sign-in (TOTP and backup codes)", () => {
  it("returns a challenge instead of a session after setup, and a correct code completes it", async () => {
    const a = await enrolled("ada@example.com", "203.0.113.20");
    expect(a.setup.backupCodes.length).toBeGreaterThan(0);
    const res = await signIn(a.auth, "ada@example.com", "203.0.113.20");
    expect(await res.json()).toMatchObject({ twoFactorRedirect: true });
    expect(cookiesOf(res)).not.toContain("session_token");
    const verify = await a.auth.handler(post("/two-factor/verify-totp", { code: await a.totp() }, cookiesOf(res), "203.0.113.20"));
    expect(verify.status).toBe(200);
    expect(cookiesOf(verify)).toContain("session_token");
  });

  it("fails a wrong code", async () => {
    const a = await enrolled("ada@example.com", "203.0.113.21");
    const res = await signIn(a.auth, "ada@example.com", "203.0.113.21");
    const verify = await a.auth.handler(post("/two-factor/verify-totp", { code: "000000" }, cookiesOf(res), "203.0.113.21"));
    expect(verify.status).toBe(401);
    expect(cookiesOf(verify)).not.toContain("session_token");
  });

  it("accepts a backup code once", async () => {
    const a = await enrolled("ada@example.com", "203.0.113.22");
    const backup = a.setup.backupCodes[0];
    const first = await signIn(a.auth, "ada@example.com", "203.0.113.22");
    const ok = await a.auth.handler(post("/two-factor/verify-backup-code", { code: backup }, cookiesOf(first), "203.0.113.22"));
    expect(ok.status).toBe(200);
    const second = await signIn(a.auth, "ada@example.com", "203.0.113.22");
    const again = await a.auth.handler(post("/two-factor/verify-backup-code", { code: backup }, cookiesOf(second), "203.0.113.22"));
    expect(again.status).toBe(401);
  });

  // Choice: the plugin's own account lockout applies (10 consecutive wrong codes lock the
  // account for 15 minutes), not lib/auth/lockout.ts, which counts password guesses only.
  it("locks the second factor after repeated wrong codes (plugin account lockout)", async () => {
    const a = await enrolled("ada@example.com", "203.0.113.23");
    const res = await signIn(a.auth, "ada@example.com", "203.0.113.23");
    const challenge = cookiesOf(res);
    for (let i = 0; i < 10; i++) {
      await a.auth.handler(post("/two-factor/verify-totp", { code: "000000" }, challenge, "203.0.113.23"));
    }
    const locked = await a.auth.handler(post("/two-factor/verify-totp", { code: await a.totp() }, challenge, "203.0.113.23"));
    expect(locked.status).not.toBe(200);
    expect(cookiesOf(locked)).not.toContain("session_token");
  });

  it("acts only on the signed-in user", async () => {
    const ada = await enrolled("ada@example.com", "203.0.113.24");
    const eve = await account("eve@example.com", "203.0.113.25");
    // Eve's disable acts on Eve only (no target user id exists); without a session it is refused.
    await disableTwoFactor(eve.auth, eve.headers, PASSWORD);
    await expect(disableTwoFactor(eve.auth, new Headers(), PASSWORD)).rejects.toThrow();
    const [row] = await db.select().from(user).where(eq(user.id, ada.userId));
    expect(row.twoFactorEnabled).toBe(true);
    expect(await db.select().from(twoFactor).where(eq(twoFactor.userId, ada.userId))).toHaveLength(1);
    // Enabling ends the old session; sign in again through the challenge.
    const challenge = await signIn(ada.auth, "ada@example.com", "203.0.113.24");
    const full = await ada.auth.handler(post("/two-factor/verify-totp", { code: await ada.totp() }, cookiesOf(challenge), "203.0.113.24"));
    await disableTwoFactor(ada.auth, new Headers({ cookie: cookiesOf(full) }), PASSWORD);
    const [after] = await db.select().from(user).where(eq(user.id, ada.userId));
    expect(after.twoFactorEnabled).toBe(false);
  });

  it("refuses setup with a wrong password", async () => {
    const a = await account("ada@example.com", "203.0.113.26");
    await expect(startTwoFactorSetup(a.auth, a.headers, "wrong password!!")).rejects.toThrow();
  });
});

const sessionUser = async (a: { auth: ReturnType<typeof testAuth>["auth"] }, cookie: string) => {
  const current = await a.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!current) throw new Error("no session");
  return current.user;
};

describe("required two-factor gate", () => {
  it("sends a member without two-factor to setup once the instance requires it, and lets them through after setup", async () => {
    const eve = await account("eve@example.com", "203.0.113.30");
    expect(await mustSetUpTwoFactor(db, await sessionUser(eve, eve.cookie))).toBe(false);

    await requireTwoFactorOn();
    expect(await mustSetUpTwoFactor(db, await sessionUser(eve, eve.cookie))).toBe(true);

    // Setup works from the gated session: start, confirm with a first code.
    const setup = await startTwoFactorSetup(eve.auth, eve.headers, PASSWORD);
    const secret = base32.decode(new URL(setup.totpUri).searchParams.get("secret") as string);
    const confirmed = await eve.auth.api.verifyTOTP({ headers: eve.headers, body: { code: await createOTP(secret).totp() }, returnHeaders: true });
    const fresh = confirmed.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");
    expect(await mustSetUpTwoFactor(db, await sessionUser(eve, fresh))).toBe(false);
  });

  it("does not apply when people sign in only through the identity provider", async () => {
    const eve = await account("eve@example.com", "203.0.113.31");
    await requireTwoFactorOn();
    expect(await mustSetUpTwoFactor(db, await sessionUser(eve, eve.cookie), { oidcOnly: true })).toBe(false);
  });

  it("lets a member without a password (email link or provider) set up two-factor", async () => {
    const { auth, sent } = testAuth(db);
    await auth.handler(authRequest("/sign-in/magic-link", { email: "pat@example.com", callbackURL: "/dashboard" }, "203.0.113.32"));
    const link = (sent.find((m) => m.to === "pat@example.com")?.props as { url: string }).url;
    const res = await auth.handler(new Request(`http://localhost:3000/api/auth/magic-link/verify?token=${tokenFromUrl(link)}&callbackURL=%2Fdashboard`, { headers: { "x-forwarded-for": "203.0.113.32, 10.0.0.2" } }));
    const headers = new Headers({ cookie: cookiesOf(res) });
    const [row] = await db.select().from(user).where(eq(user.email, "pat@example.com"));
    expect(await hasPassword(db, row.id)).toBe(false);
    const setup = await startTwoFactorSetup(auth, headers, undefined);
    expect(setup.backupCodes.length).toBeGreaterThan(0);
  });
});

describe("email sign-in link with two-factor on", () => {
  it("asks for the code instead of signing in, and a correct code completes it", async () => {
    const a = await enrolled("ada@example.com", "203.0.113.40");
    const { auth, sent } = { auth: a.auth, sent: [] as { to: string; props: Record<string, unknown> }[] };
    const mailer = testAuth(db);
    await mailer.auth.handler(authRequest("/sign-in/magic-link", { email: "ada@example.com", callbackURL: "/bookings" }, "203.0.113.41"));
    sent.push(...(mailer.sent as typeof sent));
    const link = sent.find((m) => m.to === "ada@example.com")?.props.url as string;
    const res = await auth.handler(
      new Request(`http://localhost:3000/api/auth/magic-link/verify?token=${tokenFromUrl(link)}&callbackURL=%2Fbookings`, { headers: { "x-forwarded-for": "203.0.113.41, 10.0.0.2" } }),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/two-factor?next=%2Fbookings");
    const challenge = cookiesOf(res);
    expect(challenge).not.toContain("session_token");
    expect(challenge).toContain("two_factor");
    expect(await db.select().from(session).where(eq(session.userId, a.userId))).toHaveLength(1); // only the enrolment session

    const verify = await auth.handler(post("/two-factor/verify-totp", { code: await a.totp() }, challenge, "203.0.113.41"));
    expect(verify.status).toBe(200);
    expect(cookiesOf(verify)).toContain("session_token");
  });
});

describe("email check link with two-factor on", () => {
  it("asks for the code instead of signing in after the email check", async () => {
    const a = await enrolled("ada@example.com", "203.0.113.42");
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, a.userId));
    const mailer = testAuth(db);
    await mailer.auth.handler(authRequest("/send-verification-email", { email: "ada@example.com", callbackURL: "/dashboard" }, "203.0.113.43"));
    const link = (mailer.sent.find((m) => m.to === "ada@example.com")?.props as { url: string }).url;
    const res = await a.auth.handler(
      new Request(`http://localhost:3000/api/auth/verify-email?token=${tokenFromUrl(link)}&callbackURL=%2Fdashboard`, { headers: { "x-forwarded-for": "203.0.113.43, 10.0.0.2" } }),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/two-factor?next=%2Fdashboard");
    const challenge = cookiesOf(res);
    expect(challenge).not.toContain("session_token");
    expect(challenge).toContain("two_factor");
    expect((await db.select().from(user).where(eq(user.id, a.userId)))[0].emailVerified).toBe(true);
    const verify = await a.auth.handler(post("/two-factor/verify-totp", { code: await a.totp() }, challenge, "203.0.113.43"));
    expect(verify.status).toBe(200);
  });
});

describe("the operator's reset (cli reset-two-factor)", () => {
  it("resets two-factor for the account with that email, whatever its case, and signs it out", async () => {
    const a = await enrolled("ada@example.com", "203.0.113.70");
    expect(await resetTwoFactorByEmail(db, "  ADA@example.com ", TEST_ORGANIZATION)).toBe(true);
    const [row] = await db.select().from(user).where(eq(user.id, a.userId));
    expect(row.twoFactorEnabled).toBe(false);
    expect(await db.select().from(twoFactor).where(eq(twoFactor.userId, a.userId))).toHaveLength(0);
    expect(await db.select().from(session).where(eq(session.userId, a.userId))).toHaveLength(0);
    expect(cookiesOf(await signIn(a.auth, "ada@example.com", "203.0.113.71"))).toContain("session_token");
  });

  it("reports an email with no account", async () => {
    expect(await resetTwoFactorByEmail(db, "nobody@example.com", TEST_ORGANIZATION)).toBe(false);
  });
});

describe("backup codes and the administrator's reset", () => {
  it("regenerates backup codes with the password, and the old ones stop working", async () => {
    const a = await enrolled("ada@example.com", "203.0.113.50");
    const challenge = await signIn(a.auth, "ada@example.com", "203.0.113.50");
    const full = await a.auth.handler(post("/two-factor/verify-totp", { code: await a.totp() }, cookiesOf(challenge), "203.0.113.50"));
    const headers = new Headers({ cookie: cookiesOf(full) });
    await expect(regenerateBackupCodes(a.auth, headers, "wrong password!!")).rejects.toThrow();
    const codes = await regenerateBackupCodes(a.auth, headers, PASSWORD);
    expect(codes).toHaveLength(a.setup.backupCodes.length);
    expect(codes).not.toContain(a.setup.backupCodes[0]);

    const old = await signIn(a.auth, "ada@example.com", "203.0.113.51");
    expect((await a.auth.handler(post("/two-factor/verify-backup-code", { code: a.setup.backupCodes[0] }, cookiesOf(old), "203.0.113.51"))).status).toBe(401);
    const next = await signIn(a.auth, "ada@example.com", "203.0.113.52");
    expect((await a.auth.handler(post("/two-factor/verify-backup-code", { code: codes[0] }, cookiesOf(next), "203.0.113.52"))).status).toBe(200);
  });

  it("an administrator's reset turns two-factor off, signs the member out, and the requirement sends them to setup again", async () => {
    const a = await enrolled("ada@example.com", "203.0.113.60");
    await db.insert(verification).values({ id: "td", identifier: "trust-device-x", value: a.userId, expiresAt: new Date(Date.now() + 60_000) });
    await resetTwoFactor(db, a.userId);

    const [row] = await db.select().from(user).where(eq(user.id, a.userId));
    expect(row.twoFactorEnabled).toBe(false);
    expect(await db.select().from(twoFactor).where(eq(twoFactor.userId, a.userId))).toHaveLength(0);
    expect(await db.select().from(session).where(eq(session.userId, a.userId))).toHaveLength(0);
    expect(await db.select().from(verification).where(eq(verification.identifier, "trust-device-x"))).toHaveLength(0);

    // The password alone signs in again, and a required instance sends them to setup.
    const res = await signIn(a.auth, "ada@example.com", "203.0.113.61");
    expect(cookiesOf(res)).toContain("session_token");
    await requireTwoFactorOn();
    expect(await mustSetUpTwoFactor(db, await sessionUser(a, cookiesOf(res)))).toBe(true);
  });

  it("reports whether an account has a password", async () => {
    const a = await account("ada@example.com", "203.0.113.62");
    expect(await hasPassword(db, a.userId)).toBe(true);
  });
});
