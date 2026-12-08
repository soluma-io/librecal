import { describe, expect, it } from "vitest";
import { isTwoFactorVerify, signInMethod } from "./audit";

describe("signInMethod (ADM-010)", () => {
  it("names the method of each sign-in path", () => {
    expect(signInMethod("/sign-in/email")).toBe("password");
    expect(signInMethod("/magic-link/verify")).toBe("email_link");
    expect(signInMethod("/verify-email")).toBe("email_link");
    expect(signInMethod("/callback/:id", { id: "google" })).toBe("social:google");
    expect(signInMethod("/callback/:id", { id: "microsoft" })).toBe("social:microsoft");
    expect(signInMethod("/callback/:id", { id: "oidc" })).toBe("oidc");
    expect(signInMethod("/sso/saml2/callback/:providerId")).toBe("sso");
  });

  it("is null for paths that make sessions without signing in", () => {
    for (const path of ["/change-password", "/two-factor/disable", "/update-user", "/callback/:id", "/admin/impersonate-user", undefined]) {
      expect(signInMethod(path)).toBeNull();
    }
  });

  it("knows the two-factor code paths", () => {
    expect(isTwoFactorVerify("/two-factor/verify-totp")).toBe(true);
    expect(isTwoFactorVerify("/two-factor/verify-backup-code")).toBe(true);
    expect(isTwoFactorVerify("/sign-in/email")).toBe(false);
  });
});
