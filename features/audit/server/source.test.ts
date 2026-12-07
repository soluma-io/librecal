import { describe, expect, it } from "vitest";
import { auditActorOf, auditSourceOf, sourceFields, teamAuditSource } from "./source";

describe("audit sources (ADM-010)", () => {
  it("builds the actor from a session user, with an impersonating admin when there is one", () => {
    expect(auditActorOf({ id: "ada", name: "Ada", email: "ada@example.com" })).toEqual({ id: "ada", label: "Ada <ada@example.com>", impersonatorId: null });
    expect(auditActorOf({ id: "ada", name: "", email: "ada@example.com" }, "root")).toEqual({ id: "ada", label: "ada@example.com", impersonatorId: "root" });
  });

  it("keeps the client address and a trimmed user agent of the request", () => {
    const headers = new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.9, 10.0.0.2", "user-agent": `UA ${"x".repeat(600)}` });
    const source = auditSourceOf({ id: "ada", name: "Ada", email: "ada@example.com" }, headers, ["10.0.0.0/8"]);
    expect(source.ip).toBe("203.0.113.9");
    expect(source.userAgent).toHaveLength(500);
    expect(auditSourceOf({ id: "ada" }, null, []).ip).toBeNull();
  });

  it("spreads into recordAudit's input", () => {
    expect(sourceFields({ actor: { id: "ada" }, ip: "203.0.113.9", userAgent: "UA" })).toEqual({ actor: { id: "ada" }, ip: "203.0.113.9", userAgent: "UA" });
    expect(sourceFields(undefined)).toEqual({ actor: null, ip: null, userAgent: null });
  });

  it("falls back to the bare team actor, marking requests made through an app", () => {
    const source = { actor: { id: "ada", label: "Ada <ada@example.com>" }, ip: "203.0.113.9", userAgent: "UA" };
    expect(teamAuditSource({ id: "ada", role: "admin", source })).toBe(source);
    expect(teamAuditSource({ id: "ada", role: "user", viaApp: true })).toEqual({ actor: { id: "ada" }, ip: null, userAgent: null, viaApp: true });
    expect(teamAuditSource({ id: "ada", role: "user" })).toEqual({ actor: { id: "ada" }, ip: null, userAgent: null });
  });
});
