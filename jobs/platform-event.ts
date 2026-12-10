import type { Job } from "pg-boss";
import { DELIVERY_HEADER, EVENT_HEADER, SIGNATURE_HEADER, signatureHeader } from "@/features/webhooks/signature";
import { createSafeFetch } from "@/lib/integrations/safe-fetch";
import type { FetchLike } from "@/lib/integrations/types";
import { jobOrganization } from "@/lib/jobs/enqueue";
import type { QueuePayload } from "@/lib/jobs/queues";
import { errorSummary, logger } from "@/lib/logger";

export const PLATFORM_USER_AGENT = "Meetpad-Platform/1";

export type PlatformEventDeps = {
  /** PLATFORM_EVENTS_URL: none configured, nothing is sent. */
  url: string | undefined;
  /** PLATFORM_EVENTS_SECRET: required by lib/env.ts whenever the URL is set. */
  secret: string | undefined;
  fetch?: FetchLike;
  now?: () => number;
};

/**
 * The control plane's URL is the operator's own service, often on a private network next to the
 * server, so private addresses are allowed (unlike a member's webhook). Redirects are not
 * followed, and the answer is read only up to a small size.
 */
export function platformFetch(): FetchLike {
  return createSafeFetch({ allowPrivate: true, timeoutMs: 10_000, maxBytes: 64 * 1024, maxRedirects: 0 });
}

/**
 * Tells the platform's control plane about an organization (ADR-0023, Stage 5): one signed POST per
 * event, signed like a webhook (`X-Meetpad-Signature`, HMAC-SHA256 over `t.body`). Any answer but
 * 2xx throws, so pg-boss retries with backoff for about a day before the dead letter.
 */
export function createPlatformEventHandler(deps: PlatformEventDeps) {
  const fetchFn = deps.fetch ?? platformFetch();
  const now = deps.now ?? Date.now;
  return async (jobs: Job<QueuePayload<"platformEvent">>[]): Promise<void> => {
    for (const job of jobs) {
      if (!deps.url || !deps.secret) {
        logger.info("platform.event_skipped", { jobId: job.id, type: job.data.type, reason: "no_url" });
        continue;
      }
      const body = JSON.stringify({
        id: job.id,
        type: job.data.type,
        occurredAt: new Date(job.data.occurredAt).toISOString(),
        organizationId: jobOrganization(job),
        data: job.data.data,
      });
      const headers = new Headers({
        "content-type": "application/json",
        "user-agent": PLATFORM_USER_AGENT,
        [EVENT_HEADER]: job.data.type,
        [DELIVERY_HEADER]: job.id,
        [SIGNATURE_HEADER]: signatureHeader(deps.secret, Math.floor(now() / 1000), body),
      });
      let status: number;
      try {
        const response = await fetchFn(deps.url, { method: "POST", headers, body });
        status = response.status;
        await response.body?.cancel().catch(() => undefined);
      } catch (error) {
        logger.warn("platform.event_failed", { jobId: job.id, type: job.data.type, ...errorSummary(error) });
        throw error;
      }
      if (status < 200 || status >= 300) {
        logger.warn("platform.event_failed", { jobId: job.id, type: job.data.type, status });
        throw new Error(`The control plane answered ${status}`);
      }
      logger.info("platform.event_sent", { jobId: job.id, type: job.data.type, status });
    }
  };
}
