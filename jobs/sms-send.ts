import type { Database } from "@/db/client";
import { isOptedOut, recordOptOut } from "@/features/workflows/server/sms-opt-out";
import { hitAccountLimit } from "@/lib/auth/lockout";
import { smsDailyCap } from "@/lib/entitlements";
import type { Cipher } from "@/lib/crypto/encryption";
import type { SmsSender } from "@/lib/integrations/sms";
import { smsSendPayload } from "@/lib/jobs/queues";
import { logger } from "@/lib/logger";

const DAY_MS = 24 * 3_600_000;

export type SmsSendDeps = {
  db: Database;
  cipher: Cipher;
  sms: SmsSender | null;
  now?: () => number;
  /** SMS_PER_NUMBER_DAILY and SMS_DAILY_LIMIT. */
  perNumberDaily?: number;
  dailyLimit?: number;
  /** The organization's plan's daily SMS limit (lib/entitlements.ts); null or unset: none. */
  planDailyLimit?: () => Promise<number | null>;
};

/**
 * Sends one SMS (NTF-009). It checks the opt-out again, applies the per-number and the
 * instance-wide daily caps (they bound what a public routing form can spend), and throws on a
 * failure that is not permanent so pg-boss retries that one message.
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
      const capped =
        (await hitAccountLimit(deps.db, { key: `sms:to:${to}`, windowMs: DAY_MS, max: deps.perNumberDaily ?? 5, now })) ||
        (await hitAccountLimit(deps.db, {
          key: "sms:instance",
          windowMs: DAY_MS,
          max: smsDailyCap(deps.dailyLimit ?? 500, { smsDailyLimit: (await deps.planDailyLimit?.()) ?? null }),
          now,
        }));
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
