import { describe, expect, it } from "vitest";
import type { DomainView } from "../server/service";
import { domainRowView, domainState } from "./view";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 10, 12);
const options = { when: (at: Date) => at.toISOString(), now: NOW, graceMs: 72 * HOUR, pendingTtlMs: 7 * 24 * HOUR };

const domain = (over: Partial<DomainView> = {}): DomainView => ({
  host: "book.acme.com",
  kind: "custom",
  isPrimary: false,
  serving: false,
  verifiedAt: null,
  createdAt: new Date(NOW - HOUR),
  token: "mp-0123",
  checkedAt: null,
  checkResult: null,
  failingSince: null,
  pendingSince: new Date(NOW - HOUR),
  ...over,
});

describe("a domain's state", () => {
  it("serves as a subdomain, waits, is verified, or is failing", () => {
    expect(domainState(domain({ kind: "subdomain" }))).toBe("serving");
    expect(domainState(domain())).toBe("pending");
    expect(domainState(domain({ verifiedAt: new Date(NOW) }))).toBe("verified");
    expect(domainState(domain({ verifiedAt: new Date(NOW), failingSince: new Date(NOW) }))).toBe("failing");
  });
});

describe("domainRowView", () => {
  it("writes the times and the end of a failing domain's grace period", () => {
    const since = new Date(NOW - 2 * HOUR);
    const view = domainRowView(
      domain({ verifiedAt: new Date(NOW - 48 * HOUR), serving: true, failingSince: since, checkedAt: new Date(NOW), checkResult: "missing" }),
      options,
    );
    expect(view).toMatchObject({
      state: "failing",
      added: new Date(NOW - HOUR).toISOString(),
      checked: new Date(NOW).toISOString(),
      checkResult: "missing",
      failing: { since: since.toISOString(), until: new Date(since.getTime() + 72 * HOUR).toISOString() },
      expired: false,
    });
  });

  it("marks a domain waiting longer than the re-check job looks as expired", () => {
    expect(domainRowView(domain({ createdAt: new Date(NOW - 30 * 24 * HOUR), pendingSince: new Date(NOW - 8 * 24 * HOUR) }), options)).toMatchObject({ state: "pending", expired: true, checked: null, failing: null });
    expect(domainRowView(domain(), options).expired).toBe(false);
    expect(domainRowView(domain({ kind: "subdomain", createdAt: new Date(0), pendingSince: new Date(0) }), options).expired).toBe(false);
  });
});
