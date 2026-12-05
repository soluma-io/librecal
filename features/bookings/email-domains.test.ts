import { describe, expect, it } from "vitest";
import { emailAllowed } from "./email-domains";

describe("emailAllowed", () => {
  it("allows everything without a rule", () => {
    expect(emailAllowed(null, "a@anything.io")).toBe(true);
  });

  it("allow mode accepts only listed domains, case-insensitively", () => {
    const rule = { mode: "allow", domains: ["acme.com"] } as const;
    expect(emailAllowed(rule, "a@acme.com")).toBe(true);
    expect(emailAllowed(rule, "a@ACME.com")).toBe(true);
    expect(emailAllowed(rule, "a@evil.com")).toBe(false);
    expect(emailAllowed(rule, "a@acme.com.evil.io")).toBe(false);
  });

  it("block mode with a wildcard blocks subdomains but not the bare domain", () => {
    const rule = { mode: "block", domains: ["*.spam.io"] } as const;
    expect(emailAllowed(rule, "a@x.spam.io")).toBe(false);
    expect(emailAllowed(rule, "a@spam.io")).toBe(true);
  });

  it("compares the part after the last @", () => {
    const rule = { mode: "allow", domains: ["acme.com"] } as const;
    expect(emailAllowed(rule, '"a@evil.com"@acme.com')).toBe(true);
    expect(emailAllowed(rule, "a@acme.com@evil.com")).toBe(false);
  });
});
