import type { CheckResult } from "@/lib/tenant/dns";
import type { DomainView } from "../server/service";

/**
 * A domain as the Domains section and its sheet show it, worked out on the server: its state, and
 * its times already written in the viewer's language and zone (the client formats nothing).
 *
 * - `serving`: the organization's own subdomain (it always serves);
 * - `verified`: a custom domain whose TXT record was found;
 * - `failing`: a verified custom domain whose record is gone: it serves until `failing.until`;
 * - `pending`: a custom domain waiting for its record (`expired` once the re-check job gave up on it).
 */
export type DomainState = "serving" | "verified" | "failing" | "pending";

export type DomainRowView = {
  host: string;
  kind: DomainView["kind"];
  isPrimary: boolean;
  serving: boolean;
  state: DomainState;
  added: string;
  checked: string | null;
  checkResult: CheckResult | null;
  failing: { since: string; until: string } | null;
  /** Waiting for longer than the re-check job looks for its record: only "Verify now" verifies it. */
  expired: boolean;
};

export function domainState(domain: Pick<DomainView, "kind" | "verifiedAt" | "failingSince">): DomainState {
  if (domain.kind === "subdomain") return "serving";
  if (domain.verifiedAt === null) return "pending";
  return domain.failingSince ? "failing" : "verified";
}

export function domainRowView(
  domain: DomainView,
  options: { when: (at: Date) => string; now: number; graceMs: number; pendingTtlMs: number },
): DomainRowView {
  const state = domainState(domain);
  return {
    host: domain.host,
    kind: domain.kind,
    isPrimary: domain.isPrimary,
    serving: domain.serving,
    state,
    added: options.when(domain.createdAt),
    checked: domain.checkedAt ? options.when(domain.checkedAt) : null,
    checkResult: domain.checkResult,
    failing:
      state === "failing" && domain.failingSince
        ? { since: options.when(domain.failingSince), until: options.when(new Date(domain.failingSince.getTime() + options.graceMs)) }
        : null,
    expired: state === "pending" && options.now - domain.pendingSince.getTime() >= options.pendingTtlMs,
  };
}
