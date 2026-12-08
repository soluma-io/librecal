import { describe, expect, it } from "vitest";
import { createCipher } from "@/lib/crypto/encryption";
import { checkOAuthState, oauthCookieFrom, sealOAuthState } from "./oauth-state";

const cipher = createCipher({ current: Buffer.alloc(32, 3).toString("base64") });
const state = { state: "s".repeat(22), verifier: "v".repeat(43), provider: "google", userId: "u1", expiresAt: 10_000 };
const expected = { state: state.state, provider: "google", userId: "u1", now: 5_000 };

describe("OAuth state cookie", () => {
  it("accepts the matching state for the same user and provider", () => {
    expect(checkOAuthState(cipher, sealOAuthState(cipher, state), expected)).toEqual({ ok: true, state });
  });

  it.each([
    ["a different state (CSRF)", { state: "x".repeat(22) }],
    ["another provider", { provider: "microsoft" }],
    ["another signed-in user", { userId: "u2" }],
    ["no state parameter", { state: null }],
  ])("rejects %s", (_label, patch) => {
    expect(checkOAuthState(cipher, sealOAuthState(cipher, state), { ...expected, ...patch })).toEqual({ ok: false, reason: "mismatch" });
  });

  it("rejects expired, missing and tampered cookies", () => {
    expect(checkOAuthState(cipher, sealOAuthState(cipher, state), { ...expected, now: 20_000 })).toMatchObject({ reason: "expired" });
    expect(checkOAuthState(cipher, undefined, expected)).toMatchObject({ reason: "missing" });
    const other = createCipher({ current: Buffer.alloc(32, 4).toString("base64") });
    expect(checkOAuthState(cipher, sealOAuthState(other, state), expected)).toMatchObject({ reason: "tampered" });
  });

  it("seals under the Meetpad label and still opens a cookie sealed before the rename", () => {
    const sealed = sealOAuthState(cipher, state);
    expect(() => cipher.decrypt(sealed, "meetpad:oauth-state")).not.toThrow();
    const before = cipher.encrypt(JSON.stringify(state), "opencalendar:oauth-state");
    expect(checkOAuthState(cipher, before, expected)).toEqual({ ok: true, state });
    const otherLabel = cipher.encrypt(JSON.stringify(state), "something-else");
    expect(checkOAuthState(cipher, otherLabel, expected)).toMatchObject({ reason: "tampered" });
  });

  it("reads the meetpad_oauth cookie, and the oc_oauth cookie set before the rename", () => {
    expect(oauthCookieFrom("a=1; meetpad_oauth=new%3D; b=2")).toBe("new%3D");
    expect(oauthCookieFrom("a=1; oc_oauth=old")).toBe("old");
    expect(oauthCookieFrom("oc_oauth=old; meetpad_oauth=new")).toBe("new");
    expect(oauthCookieFrom("xmeetpad_oauth=no")).toBeUndefined();
    expect(oauthCookieFrom(null)).toBeUndefined();
  });
});
