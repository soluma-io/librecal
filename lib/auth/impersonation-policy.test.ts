import { describe, expect, it } from "vitest";
import {
  actionVerdict,
  isServerActionRequest,
  auditActorFromSession,
  authEndpointVerdict,
  canOfferImpersonation,
  decideStart,
  IMPERSONATION_SECONDS,
  impersonationStatus,
  isConsentLowered,
  refusalHref,
} from "./impersonation-policy";

const NOW = Date.UTC(2026, 11, 7, 10, 0);
const member = { id: "m1", role: "user", disabledAt: null, impersonationConsent: "read" } as const;
const admin = { id: "a1", role: "admin", disabledAt: null, impersonating: false } as const;

describe("decideStart (ADM-016)", () => {
  it("lets an admin view a member who allowed viewing", () => {
    expect(decideStart({ actor: admin, target: member, mode: "read" })).toEqual({ ok: true });
  });

  it("refuses a caller who is not an admin, a disabled admin or an admin who is already signed in as someone", () => {
    expect(decideStart({ actor: { ...admin, role: "user" }, target: member, mode: "read" })).toEqual({ ok: false, reason: "NOT_ADMIN" });
    expect(decideStart({ actor: { ...admin, disabledAt: new Date(NOW) }, target: member, mode: "read" })).toEqual({ ok: false, reason: "NOT_ADMIN" });
    expect(decideStart({ actor: { ...admin, impersonating: true }, target: member, mode: "read" })).toEqual({ ok: false, reason: "NOT_ADMIN" });
  });

  it("refuses an unknown member, yourself, an admin and a disabled member", () => {
    expect(decideStart({ actor: admin, target: null, mode: "read" })).toEqual({ ok: false, reason: "NOT_FOUND" });
    expect(decideStart({ actor: admin, target: { ...member, id: "a1" }, mode: "read" })).toEqual({ ok: false, reason: "SELF" });
    expect(decideStart({ actor: admin, target: { ...member, role: "admin" }, mode: "read" })).toEqual({ ok: false, reason: "TARGET_ADMIN" });
    expect(decideStart({ actor: admin, target: { ...member, disabledAt: new Date(NOW) }, mode: "read" })).toEqual({ ok: false, reason: "TARGET_DISABLED" });
  });

  it("follows the member's consent: none refuses, view only refuses changes, changes allows both", () => {
    expect(decideStart({ actor: admin, target: { ...member, impersonationConsent: "none" }, mode: "read" })).toEqual({ ok: false, reason: "NO_CONSENT" });
    expect(decideStart({ actor: admin, target: member, mode: "write" })).toEqual({ ok: false, reason: "WRITE_NOT_ALLOWED" });
    expect(decideStart({ actor: admin, target: { ...member, impersonationConsent: "write" }, mode: "write" })).toEqual({ ok: true });
    expect(decideStart({ actor: admin, target: { ...member, impersonationConsent: "write" }, mode: "read" })).toEqual({ ok: true });
  });

  it("treats an unknown consent value as none", () => {
    expect(decideStart({ actor: admin, target: { ...member, impersonationConsent: "maybe" }, mode: "read" })).toEqual({ ok: false, reason: "NO_CONSENT" });
  });
});

describe("canOfferImpersonation", () => {
  it("offers the action only for a consenting, active member who is not you and not an admin", () => {
    expect(canOfferImpersonation({ self: false, target: member })).toBe(true);
    expect(canOfferImpersonation({ self: true, target: member })).toBe(false);
    expect(canOfferImpersonation({ self: false, target: { ...member, role: "admin" } })).toBe(false);
    expect(canOfferImpersonation({ self: false, target: { ...member, disabledAt: new Date(NOW) } })).toBe(false);
    expect(canOfferImpersonation({ self: false, target: { ...member, impersonationConsent: "none" } })).toBe(false);
  });
});

describe("isConsentLowered", () => {
  it("is true only when the new consent allows less", () => {
    expect(isConsentLowered("write", "read")).toBe(true);
    expect(isConsentLowered("write", "none")).toBe(true);
    expect(isConsentLowered("read", "none")).toBe(true);
    expect(isConsentLowered("none", "read")).toBe(false);
    expect(isConsentLowered("read", "write")).toBe(false);
    expect(isConsentLowered("read", "read")).toBe(false);
  });
});

const session = (over: Partial<{ impersonatedBy: string | null; impersonationWrite: boolean; createdAt: Date; expiresAt: Date }> = {}) => ({
  session: {
    impersonatedBy: "a1",
    impersonationWrite: false,
    createdAt: new Date(NOW - 10 * 60_000),
    expiresAt: new Date(NOW + 50 * 60_000),
    ...over,
  },
  user: { id: "m1", name: "Mo", email: "mo@example.com", role: "user", disabledAt: null, impersonationConsent: "write" },
});

describe("impersonationStatus", () => {
  it("is none for a normal session", () => {
    expect(impersonationStatus(session({ impersonatedBy: null }), NOW)).toEqual({ kind: "none" });
  });

  it("is active, read only, until the earlier of the expiry and an hour after the start", () => {
    expect(impersonationStatus(session(), NOW)).toEqual({ kind: "active", impersonatorId: "a1", write: false, endsAt: new Date(NOW + 50 * 60_000) });
    // A refreshed expiry (a dropped "don't remember" cookie) never extends it past the hour.
    const refreshed = session({ expiresAt: new Date(NOW + 7 * 86_400_000) });
    expect(impersonationStatus(refreshed, NOW)).toMatchObject({ kind: "active", endsAt: new Date(NOW - 10 * 60_000 + IMPERSONATION_SECONDS * 1000) });
  });

  it("allows changes only while both the session and the member's consent allow them", () => {
    expect(impersonationStatus(session({ impersonationWrite: true }), NOW)).toMatchObject({ kind: "active", write: true });
    const lowered = { ...session({ impersonationWrite: true }), user: { ...session().user, impersonationConsent: "read" } };
    expect(impersonationStatus(lowered, NOW)).toMatchObject({ kind: "active", write: false });
  });

  it("has ended after the hour, when consent is gone, when the member became an admin or was disabled", () => {
    expect(impersonationStatus(session({ createdAt: new Date(NOW - IMPERSONATION_SECONDS * 1000) }), NOW)).toEqual({ kind: "ended" });
    expect(impersonationStatus(session({ expiresAt: new Date(NOW) }), NOW)).toEqual({ kind: "ended" });
    const base = session();
    expect(impersonationStatus({ ...base, user: { ...base.user, impersonationConsent: "none" } }, NOW)).toEqual({ kind: "ended" });
    expect(impersonationStatus({ ...base, user: { ...base.user, role: "admin" } }, NOW)).toEqual({ kind: "ended" });
    expect(impersonationStatus({ ...base, user: { ...base.user, disabledAt: new Date(NOW) } }, NOW)).toEqual({ kind: "ended" });
  });
});

describe("authEndpointVerdict", () => {
  it("always allows reading the session, signing out and stopping", () => {
    for (const path of ["/get-session", "/sign-out", "/impersonation/stop"]) {
      expect(authEndpointVerdict(path, false)).toBe("allow");
      expect(authEndpointVerdict(path, true)).toBe("allow");
    }
  });

  it("refuses every other endpoint while viewing only", () => {
    for (const path of ["/update-user", "/change-password", "/two-factor/enable", "/delete-user", "/link-social", "/revoke-sessions", "/sign-in/email"]) {
      expect(authEndpointVerdict(path, false)).toBe("read_only");
    }
  });

  it("refuses account security even with changes allowed", () => {
    for (const path of [
      "/change-password",
      "/set-password",
      "/reset-password",
      "/verify-password",
      "/change-email",
      "/delete-user",
      "/delete-user/callback",
      "/two-factor/enable",
      "/two-factor/disable",
      "/two-factor/get-totp-uri",
      "/list-sessions",
      "/revoke-session",
      "/revoke-sessions",
      "/revoke-other-sessions",
      "/update-session",
      "/link-social",
      "/unlink-account",
      "/oauth2/link",
      "/get-access-token",
      "/refresh-token",
      "/account-info",
      "/impersonation/start",
    ]) {
      expect(authEndpointVerdict(path, true), path).toBe("account_security");
    }
    expect(authEndpointVerdict("/update-user", true)).toBe("allow");
  });
});

describe("actionVerdict", () => {
  const active = { kind: "active", impersonatorId: "a1", write: false, endsAt: new Date(NOW) } as const;

  it("never interferes with a normal session or with rendering a page", () => {
    expect(actionVerdict({ status: { kind: "none" }, serverAction: true, access: "write" })).toBe("allow");
    expect(actionVerdict({ status: active, serverAction: false, access: "write" })).toBe("allow");
    expect(actionVerdict({ status: active, serverAction: false, access: "account" })).toBe("allow");
  });

  it("refuses a Server Action that changes something while viewing only, but lets reads through", () => {
    expect(actionVerdict({ status: active, serverAction: true, access: "write" })).toBe("read_only");
    expect(actionVerdict({ status: active, serverAction: true, access: "read" })).toBe("allow");
  });

  it("records a change when changes are allowed, and refuses account security either way", () => {
    const write = { ...active, write: true };
    expect(actionVerdict({ status: write, serverAction: true, access: "write" })).toBe("record");
    expect(actionVerdict({ status: write, serverAction: true, access: "read" })).toBe("allow");
    expect(actionVerdict({ status: write, serverAction: true, access: "account" })).toBe("account_security");
    expect(actionVerdict({ status: active, serverAction: true, access: "account" })).toBe("account_security");
  });
});

describe("refusalHref", () => {
  it("returns to the page the action was sent from, marked, keeping its query", () => {
    expect(refusalHref("/settings?tab=profile", "read_only")).toBe("/settings?tab=profile&impersonation=read-only");
    expect(refusalHref("/settings?impersonation=read-only", "account_security")).toBe("/settings?impersonation=account");
  });

  it("falls back to Home for a missing or foreign path", () => {
    expect(refusalHref(null, "read_only")).toBe("/home?impersonation=read-only");
    expect(refusalHref("//evil.example/x", "read_only")).toBe("/home?impersonation=read-only");
    expect(refusalHref("https://evil.example/x", "read_only")).toBe("/home?impersonation=read-only");
  });
});

describe("auditActorFromSession", () => {
  it("names the member and carries the admin behind an impersonated session", () => {
    expect(auditActorFromSession(session())).toEqual({ id: "m1", label: "Mo <mo@example.com>", impersonatorId: "a1" });
    expect(auditActorFromSession(session({ impersonatedBy: null }))).toEqual({ id: "m1", label: "Mo <mo@example.com>", impersonatorId: null });
  });
});

describe("isServerActionRequest", () => {
  const h = (init: Record<string, string>) => new Headers(init);
  it("sees a Server Action sent by the client runtime (the next-action header)", () => {
    expect(isServerActionRequest(h({ "next-action": "abc123", "content-type": "text/plain;charset=UTF-8" }))).toBe(true);
  });
  it("sees a form posted before JavaScript loads (no header, a form body), as Next.js runs it", () => {
    expect(isServerActionRequest(h({ "content-type": "multipart/form-data; boundary=----x" }))).toBe(true);
    expect(isServerActionRequest(h({ "content-type": "application/x-www-form-urlencoded" }))).toBe(true);
    expect(isServerActionRequest(h({ "content-type": "Multipart/Form-Data; boundary=y" }))).toBe(true);
  });
  it("counts a form body only on a POST", () => {
    expect(isServerActionRequest(h({ "content-type": "multipart/form-data; boundary=x", "x-meetpad-method": "POST" }))).toBe(true);
    // An action's redirect is rendered by a GET that keeps the action's content type.
    expect(isServerActionRequest(h({ "content-type": "multipart/form-data; boundary=x", "x-meetpad-method": "GET" }))).toBe(false);
  });
  it("lets a page render through", () => {
    expect(isServerActionRequest(h({ accept: "text/html" }))).toBe(false);
    expect(isServerActionRequest(h({}))).toBe(false);
  });
});
