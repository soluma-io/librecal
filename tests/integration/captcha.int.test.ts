import { createHmac } from "node:crypto";
import { createChallenge, solveChallenge } from "altcha-lib/v1";
import { afterAll, describe, expect, it } from "vitest";
import { newChallenge, pruneCaptchaSolutions, verifyCaptcha } from "@/lib/security/captcha";
import { testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const SECRET = "c".repeat(32);

async function solve(secret = SECRET) {
  const c = await newChallenge(secret);
  const solution = await solveChallenge(c.challenge, c.salt, c.algorithm, c.maxnumber).promise;
  return { algorithm: c.algorithm, challenge: c.challenge, number: solution!.number, salt: c.salt, signature: c.signature };
}
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64");

/** A challenge as an instance issued it before the rename: its key derived with the "opencalendar:" label. */
async function solveLegacy(secret = SECRET) {
  const hmacKey = createHmac("sha256", secret).update("opencalendar:captcha:v1").digest("hex");
  const c = await createChallenge({ hmacKey, maxnumber: 100_000, expires: new Date(Date.now() + 600_000) });
  const solution = await solveChallenge(c.challenge, c.salt, c.algorithm, c.maxnumber).promise;
  return { algorithm: c.algorithm, challenge: c.challenge, number: solution!.number, salt: c.salt, signature: c.signature };
}

describe("ALTCHA anti-abuse (ADM-007)", () => {
  it("accepts a solution once, even when re-encoded", async () => {
    const solved = await solve();
    expect(await verifyCaptcha(db, SECRET, encode(solved))).toBe(true);
    expect(await verifyCaptcha(db, SECRET, encode(solved))).toBe(false);
    // Same solution with an extra key / different key order: still the same signature.
    expect(await verifyCaptcha(db, SECRET, encode({ extra: 1, ...solved }))).toBe(false);
  });

  it("rejects missing, forged or foreign solutions", async () => {
    expect(await verifyCaptcha(db, SECRET, undefined)).toBe(false);
    expect(await verifyCaptcha(db, SECRET, "not-base64-json")).toBe(false);
    expect(await verifyCaptcha(db, SECRET, encode(await solve("d".repeat(32))))).toBe(false);
  });

  it("still accepts, once, a challenge issued before the rename", async () => {
    const solved = await solveLegacy();
    expect(solved.signature).not.toBe((await solve()).signature);
    expect(await verifyCaptcha(db, SECRET, encode(solved))).toBe(true);
    expect(await verifyCaptcha(db, SECRET, encode(solved))).toBe(false);
    expect(await verifyCaptcha(db, SECRET, encode(await solveLegacy("d".repeat(32))))).toBe(false);
  });

  it("prunes expired solutions", async () => {
    await pruneCaptchaSolutions(db, Date.now() + 3_600_000);
    const solved = await solve();
    expect(await verifyCaptcha(db, SECRET, encode(solved))).toBe(true);
  });
});
