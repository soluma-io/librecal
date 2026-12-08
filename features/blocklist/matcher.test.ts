import { describe, expect, it } from "vitest";
import { domainCandidates, matchBlocklist, normalizeEntry, splitEntryLines } from "./matcher";

describe("normalizeEntry (ADM-015)", () => {
  it("trims and lower-cases an email address", () => {
    expect(normalizeEntry("email", "  Spam@Example.COM ")).toEqual({ ok: true, value: "spam@example.com" });
  });

  it("refuses an email entry that is not an address", () => {
    expect(normalizeEntry("email", "example.com")).toEqual({ ok: false });
    expect(normalizeEntry("email", "a@")).toEqual({ ok: false });
    expect(normalizeEntry("email", "")).toEqual({ ok: false });
  });

  it("keeps sub-addressing as typed: a +tag address is its own entry", () => {
    expect(normalizeEntry("email", "Ada+Promo@example.com")).toEqual({ ok: true, value: "ada+promo@example.com" });
  });

  it("trims and lower-cases a domain, stripping a leading @ or *.", () => {
    expect(normalizeEntry("domain", " Example.COM ")).toEqual({ ok: true, value: "example.com" });
    expect(normalizeEntry("domain", "@example.com")).toEqual({ ok: true, value: "example.com" });
    expect(normalizeEntry("domain", "*.example.com")).toEqual({ ok: true, value: "example.com" });
    expect(normalizeEntry("domain", "mail.example.co.uk.")).toEqual({ ok: true, value: "mail.example.co.uk" });
  });

  it("refuses a domain entry that is not a host name", () => {
    for (const bad of ["", "com", "a@example.com", "exa mple.com", "-bad.com", "example..com", "*.*.example.com", "http://example.com", `${"a".repeat(64)}.com`]) {
      expect(normalizeEntry("domain", bad), bad).toEqual({ ok: false });
    }
  });
});

describe("splitEntryLines", () => {
  it("splits a paste on lines, commas, semicolons and spaces, dropping blanks", () => {
    expect(splitEntryLines("a.com\r\n b.com, c.com;d.com  e.com\n\n")).toEqual(["a.com", "b.com", "c.com", "d.com", "e.com"]);
    expect(splitEntryLines("  \n ")).toEqual([]);
  });
});

describe("domainCandidates", () => {
  it("lists the address's domain and each parent", () => {
    expect(domainCandidates("a@Mail.Example.com")).toEqual(["mail.example.com", "example.com", "com"]);
    expect(domainCandidates("a@example.com")).toEqual(["example.com", "com"]);
  });

  it("uses the part after the last @", () => {
    expect(domainCandidates('"a@b"@example.org')).toEqual(["example.org", "org"]);
  });

  it("gives nothing for a string without a domain", () => {
    expect(domainCandidates("nobody")).toEqual([]);
    expect(domainCandidates("nobody@")).toEqual([]);
  });
});

describe("matchBlocklist (ADM-015)", () => {
  const entries = [
    { id: "d1", kind: "domain" as const, value: "example.com" },
    { id: "d2", kind: "domain" as const, value: "spam.example.com" },
    { id: "e1", kind: "email" as const, value: "bad@other.org" },
  ];

  it("blocks a domain and its subdomains, not a look-alike", () => {
    expect(matchBlocklist(entries, "a@example.com")?.id).toBe("d1");
    expect(matchBlocklist(entries, "a@mail.example.com")?.id).toBe("d1");
    expect(matchBlocklist(entries, "a@notexample.com")).toBeNull();
    expect(matchBlocklist(entries, "a@example.com.evil.net")).toBeNull();
  });

  it("prefers the most specific domain entry", () => {
    expect(matchBlocklist(entries, "a@x.spam.example.com")?.id).toBe("d2");
  });

  it("matches an email entry case-insensitively, exactly", () => {
    expect(matchBlocklist(entries, "BAD@Other.org")?.id).toBe("e1");
    expect(matchBlocklist(entries, "good@other.org")).toBeNull();
  });

  it("does not fold +tag sub-addresses onto the plain address", () => {
    expect(matchBlocklist(entries, "bad+x@other.org")).toBeNull();
    expect(matchBlocklist([{ id: "e2", kind: "email", value: "bad+x@other.org" }], "bad@other.org")).toBeNull();
  });

  it("prefers an email entry over a domain entry", () => {
    expect(matchBlocklist([...entries, { id: "e3", kind: "email", value: "a@example.com" }], "a@example.com")?.id).toBe("e3");
  });

  it("matches nothing on an empty list", () => {
    expect(matchBlocklist([], "a@example.com")).toBeNull();
  });
});
