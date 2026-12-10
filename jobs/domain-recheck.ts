import type { Database } from "@/db/client";
import { recheckCustomDomains } from "@/features/domains/server/service";
import type { TxtLookup } from "@/lib/tenant/dns";

export type DomainRecheckDeps = {
  /** The owner's connection: the job reads every organization's domains. */
  db: Database;
  lookup: TxtLookup;
  /** Only a server with several organizations serves custom domains. */
  enabled: boolean;
  /** Called when a domain started or stopped serving, so this process's directory forgets it. */
  onChanged?: () => void;
  now?: () => number;
};

/**
 * Cron, every hour (ADR-0023, Stage 7): looks up each custom domain's TXT record again. A verified
 * domain whose record has been gone for the grace period stops serving; one waiting for
 * verification is verified once its record appears; an organization whose plan dropped custom
 * domains loses their verification. See `recheckCustomDomains`.
 */
export function createDomainRecheckHandler(deps: DomainRecheckDeps) {
  return async (): Promise<void> => {
    if (!deps.enabled) return;
    const summary = await recheckCustomDomains(deps.db, { lookup: deps.lookup, now: deps.now?.() });
    if (summary.verified || summary.unverified || summary.withdrawnForPlan) deps.onChanged?.();
  };
}
