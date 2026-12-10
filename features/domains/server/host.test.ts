import { describe, expect, it } from "vitest";
import { customHostFrom, newVerificationToken } from "./service";

const server = { appUrl: "https://meet.example.com", baseDomain: "meet.example.com" };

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
});

describe("newVerificationToken", () => {
  it("is random and fits a TXT record", () => {
    const a = newVerificationToken();
    expect(a).toMatch(/^mp-[0-9a-f]{32}$/);
    expect(newVerificationToken()).not.toBe(a);
  });
});
