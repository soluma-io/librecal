import { describe, expect, it } from "vitest";
import { cnameTargetFor, customHostFrom, newVerificationToken } from "./service";

const server = { appUrl: "https://meet.example.com", baseDomains: ["meet.example.com"] };

describe("customHostFrom", () => {
  it("takes a domain name as typed, lower-cased, without scheme or trailing slash", () => {
    expect(customHostFrom("book.acme.com", server)).toEqual({ host: "book.acme.com" });
    expect(customHostFrom("  https://Book.Acme.com/ ", server)).toEqual({ host: "book.acme.com" });
    expect(customHostFrom("acme.co.uk", server)).toEqual({ host: "acme.co.uk" });
    expect(customHostFrom("book.customer.localhost", server)).toEqual({ host: "book.customer.localhost" });
  });

  it("refuses what is not a domain name", () => {
    for (const input of ["", "localhost", "book.acme.com:8443", "book.acme.com/path", "10.0.0.1", "-bad.acme.com", "bad-.acme.com", "book..acme.com", "acme.123", "a_b.acme.com", `${"a".repeat(64)}.acme.com`, "[::1]"]) {
      expect(customHostFrom(input, server), input).toEqual({ error: "invalid" });
    }
  });

  it("refuses the server's own names: its APP_URL host and anything under the platform's base domain", () => {
    expect(customHostFrom("meet.example.com", server)).toEqual({ error: "reserved" });
    expect(customHostFrom("acme.meet.example.com", server)).toEqual({ error: "reserved" });
    expect(customHostFrom("app.example.org", { appUrl: "https://app.example.org" })).toEqual({ error: "reserved" });
    expect(customHostFrom("example.com", server)).toEqual({ host: "example.com" });
  });

  it("refuses names under every offer's base domain (0.34)", () => {
    const offers = { appUrl: "https://meet.soluma.io", baseDomains: ["meetpad.app", "meet.soluma.io"] };
    expect(customHostFrom("meetpad.app", offers)).toEqual({ error: "reserved" });
    expect(customHostFrom("acme.meetpad.app", offers)).toEqual({ error: "reserved" });
    expect(customHostFrom("acme.meet.soluma.io", offers)).toEqual({ error: "reserved" });
    expect(customHostFrom("book.acme.com", offers)).toEqual({ host: "book.acme.com" });
    expect(customHostFrom("notmeetpad.app", offers)).toEqual({ host: "notmeetpad.app" });
  });
});

describe("cnameTargetFor", () => {
  const sub = (host: string) => ({ host, kind: "subdomain" as const });
  const custom = (host: string) => ({ host, kind: "custom" as const });

  it("is the organization's subdomain under its own base domain, else its first subdomain", () => {
    const domains = [custom("book.acme.com"), sub("acme.meet.soluma.io"), sub("acme.meetpad.app")];
    expect(cnameTargetFor(domains, "meetpad.app")).toBe("acme.meetpad.app");
    expect(cnameTargetFor(domains, "meet.soluma.io")).toBe("acme.meet.soluma.io");
    expect(cnameTargetFor(domains, null)).toBe("acme.meet.soluma.io");
    expect(cnameTargetFor([sub("meet.soluma.io"), sub("soluma.meet.soluma.io")], "meet.soluma.io")).toBe("meet.soluma.io");
    expect(cnameTargetFor([sub("acme.meet.soluma.io")], "meetpad.app")).toBe("acme.meet.soluma.io");
    expect(cnameTargetFor([custom("book.acme.com")], "meetpad.app")).toBeNull();
  });
});

describe("newVerificationToken", () => {
  it("is random and fits a TXT record", () => {
    const a = newVerificationToken();
    expect(a).toMatch(/^mp-[0-9a-f]{32}$/);
    expect(newVerificationToken()).not.toBe(a);
  });
});
