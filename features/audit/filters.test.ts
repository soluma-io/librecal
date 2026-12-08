import { describe, expect, it } from "vitest";
import { AUDIT_CATEGORIES, categoryOf } from "./actions";
import { auditFilterHref, dayBounds, decodeCursor, encodeCursor, parseAuditFilter } from "./filters";

describe("audit categories", () => {
  it("are the parts before the dot, each once", () => {
    expect(categoryOf("auth.sign_in")).toBe("auth");
    expect(AUDIT_CATEGORIES).toContain("auth");
    expect(new Set(AUDIT_CATEGORIES).size).toBe(AUDIT_CATEGORIES.length);
  });
});

describe("parseAuditFilter (ADM-010)", () => {
  it("reads an exact action, a category, a person, a target, dates and text", () => {
    expect(
      parseAuditFilter({ action: "auth.sign_in", actor: "u1", targetType: "team", targetId: "t1", from: "2026-12-01", to: "2026-12-07", q: " ada " }),
    ).toEqual({ action: "auth.sign_in", actor: "u1", targetType: "team", targetId: "t1", from: "2026-12-01", to: "2026-12-07", q: "ada" });
    expect(parseAuditFilter({ action: "auth.*" })).toEqual({ category: "auth" });
  });

  it("drops what it doesn't know: unknown actions, bad dates, overlong values, array values", () => {
    expect(parseAuditFilter({ action: "nope.*", from: "2026-02-30", to: "yesterday", actor: "x".repeat(101), q: ["a", "b"] })).toEqual({});
    expect(parseAuditFilter({ action: "auth.nope" })).toEqual({});
  });

  it("swaps a range given backwards", () => {
    expect(parseAuditFilter({ from: "2026-12-07", to: "2026-12-01" })).toEqual({ from: "2026-12-01", to: "2026-12-07" });
  });

  it("writes a filter back as the page's address, without the defaults", () => {
    expect(auditFilterHref("/settings/audit-log", { category: "auth", from: "2026-12-01" })).toBe("/settings/audit-log?action=auth.*&from=2026-12-01");
    expect(auditFilterHref("/settings/audit-log", { action: "user.deleted", cursor: "abc" }, { tab: "audit" })).toBe("/settings/audit-log?tab=audit&action=user.deleted&cursor=abc");
    expect(auditFilterHref("/settings/audit-log", {})).toBe("/settings/audit-log");
  });
});

describe("dayBounds", () => {
  it("turns local dates into instants in the viewer's zone, the end exclusive", () => {
    expect(dayBounds({ from: "2026-12-01", to: "2026-12-07" }, "Europe/Berlin")).toEqual({
      fromAt: new Date("2026-11-30T23:00:00Z"),
      toAt: new Date("2026-12-07T23:00:00Z"),
    });
    expect(dayBounds({ to: "2026-07-01" }, "America/New_York")).toEqual({ toAt: new Date("2026-07-02T04:00:00Z") });
    expect(dayBounds({}, "UTC")).toEqual({});
  });
});

describe("cursors", () => {
  it("round-trip the exact database time and the id", () => {
    const cursor = encodeCursor({ at: "2026-12-07T10:00:00.123456Z", id: "abc" });
    expect(decodeCursor(cursor)).toEqual({ at: "2026-12-07T10:00:00.123456Z", id: "abc" });
  });

  it("are null when tampered with", () => {
    expect(decodeCursor("not-a-cursor")).toBeNull();
    expect(decodeCursor(Buffer.from("2026-12-07~").toString("base64url"))).toBeNull();
    expect(decodeCursor(Buffer.from("drop table~x").toString("base64url"))).toBeNull();
  });
});
