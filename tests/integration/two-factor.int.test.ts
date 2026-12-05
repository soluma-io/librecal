import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { instanceSettings, twoFactor, user } from "@/db/schema";
import { confirmTwoFactor, disableTwoFactor, mustSetUpTwoFactor, startTwoFactorSetup } from "@/features/account/server/two-factor";
import { authRequest, resetDatabase, testAuth, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);
beforeEach(() => resetDatabase(db));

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

  it("mustSetUpTwoFactor is true only with the setting on and no two-factor", async () => {
    const plain = await account("eve@example.com", "203.0.113.27");
    expect(await mustSetUpTwoFactor(db, plain.userId)).toBe(false);
    await db
      .insert(instanceSettings)
      .values({ id: 1, requireTwoFactor: true })
      .onConflictDoUpdate({ target: instanceSettings.id, set: { requireTwoFactor: true } });
    expect(await mustSetUpTwoFactor(db, plain.userId)).toBe(true);
    const ada = await enrolled("ada@example.com", "203.0.113.28");
    expect(await mustSetUpTwoFactor(db, ada.userId)).toBe(false);
    expect(await mustSetUpTwoFactor(db, "nobody")).toBe(false);
  });
});
