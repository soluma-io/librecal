import type { Database } from "@/db/client";
import { isOptedOut, recordOptOut } from "@/features/workflows/server/sms-opt-out";
import { hitAccountLimit, hitAddressLimit } from "@/lib/auth/lockout";
import { type Cipher, sha256 } from "@/lib/crypto/encryption";
import { smsDailyCap } from "@/lib/entitlements";
import type { SmsSender } from "@/lib/integrations/sms";
import { smsSendPayload } from "@/lib/jobs/queues";
import { logger } from "@/lib/logger";

const DAY_MS = 24 * 3_600_000;

export type SmsSendDeps = {
  db: Database;
  cipher: Cipher;
  sms: SmsSender | null;
  now?: () => number;
  /** SMS_PER_NUMBER_DAILY: per number and day, in each organization and across the server. */
  perNumberDaily?: number;
  /**
   * The organization's daily cap (SMS_DAILY_LIMIT), read for each message so it can depend on the
   * organization (the job runs as it).
   */
  dailyLimit?: number | (() => Promise<number> | number);
  /** SMS_SERVER_DAILY_LIMIT: all organizations together, per day; unset for none. */
  serverDailyLimit?: number;
  /** The organization's plan's daily SMS limit (lib/entitlements.ts); null or unset: none. */
  planDailyLimit?: () => Promise<number | null>;
};

/**
 * Sends one SMS (NTF-009). It checks the opt-out again, applies the per-number and the daily caps
 * (they bound what a public routing form can spend), and throws on a failure that is not permanent
 * so pg-boss retries that one message.
 *
 * The caps count per organization (`rate_limit`, under row-level security), and on top of that
 * across the server (`ip_rate_limit`), so spreading messages over many organizations doesn't
 * multiply what the shared SMS account sends to one number (ADR-0023). The server-wide counter
 * keeps only a hash of the number. With one organization it counts the same messages as the
 * organization's own counter, after it, so it never stops one sooner.
 */
export function createSmsSendHandler(deps: SmsSendDeps) {
  return async (jobs: { id: string; data: unknown }[]): Promise<void> => {
    for (const job of jobs) {
      const { to, sealedBody } = smsSendPayload.parse(job.data);
      if (!deps.sms) {
        logger.info("workflow.sms_disabled", { jobId: job.id });
        continue;
      }
      if (await isOptedOut(deps.db, to)) {
        logger.info("workflow.sms_opted_out", { jobId: job.id });
        continue;
      }
      const now = new Date((deps.now ?? Date.now)());
      const perNumber = deps.perNumberDaily ?? 5;
      // The organization's cap, lowered to its plan's limit on a server with several (ADR-0023).
      const daily = smsDailyCap(typeof deps.dailyLimit === "function" ? await deps.dailyLimit() : (deps.dailyLimit ?? 500), {
        smsDailyLimit: (await deps.planDailyLimit?.()) ?? null,
      });
      const capped =
        (await hitAccountLimit(deps.db, { key: `sms:to:${to}`, windowMs: DAY_MS, max: perNumber, now })) ||
        (await hitAccountLimit(deps.db, { key: "sms:instance", windowMs: DAY_MS, max: daily, now })) ||
        (await hitAddressLimit(deps.db, { key: `sms:to:${sha256(to)}`, windowMs: DAY_MS, max: perNumber, now })) ||
        (deps.serverDailyLimit !== undefined && (await hitAddressLimit(deps.db, { key: "sms:server", windowMs: DAY_MS, max: deps.serverDailyLimit, now })));
      if (capped) {
        logger.warn("workflow.sms_capped", { jobId: job.id });
        continue;
      }
      const result = await deps.sms.send({ to, body: deps.cipher.decrypt(sealedBody) });
      if (result.ok) continue;
      if (result.optedOut) {
        await recordOptOut(deps.db, to, "provider");
        logger.info("workflow.sms_provider_opt_out", { jobId: job.id });
        continue;
      }
      if (result.permanent) {
        logger.warn("workflow.sms_failed", { jobId: job.id, error: result.error.slice(0, 200) });
        continue;
      }
      throw new Error(`sms send failed: ${result.error.slice(0, 200)}`);
    }
  };
}
