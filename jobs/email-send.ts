import type { Job } from "pg-boss";
import type { EmailBranding } from "@/features/instance/email-branding";
import type { Cipher } from "@/lib/crypto/encryption";
import { renderEmail } from "@/lib/email/templates";
import type { Mailer } from "@/lib/email/transport";
import type { Locale } from "@/lib/i18n/config";
import { recipientLocale } from "@/lib/i18n/recipient";
import { matchLocale } from "@/lib/i18n/resolve";
import { emailJobPayload, openEmail } from "@/lib/jobs/queues";
import { errorSummary, logger } from "@/lib/logger";

/** `"Name" <address>` from SMTP_FROM, which may or may not carry a display name of its own. */
function withDisplayName(from: string, name: string): string {
  const address = /<([^<>]+)>\s*$/.exec(from)?.[1] ?? from;
  return `"${name}" <${address.trim()}>`;
}

/**
 * Consumer for `email.send` (NTF-001). Throwing marks the job failed so pg-boss retries it with
 * exponential backoff; after the retry limit it moves to the dead-letter queue, which is how
 * failures are recorded.
 */
export function createEmailSendHandler(deps: {
  mailer: Mailer;
  from: string;
  cipher: Cipher;
  /** Current instance branding (ADM-011), read at send time so saved changes apply to queued mail. */
  branding?: () => Promise<EmailBranding>;
  /** The stored language of the account behind an address; null when there is none (NTF-008). */
  localeFor?: (email: string) => Promise<string | null>;
  /** The instance's default language, for recipients without an account or a language of their own. */
  defaultLocale?: () => Promise<Locale>;
}) {
  return async (jobs: Job<unknown>[]): Promise<void> => {
    for (const job of jobs) {
      let request;
      try {
        request = openEmail(deps.cipher, emailJobPayload.parse(job.data));
      } catch (error) {
        // Wrong key or a payload from an incompatible version: fail loudly, never silently.
        logger.error("email.invalid_payload", { jobId: job.id, ...errorSummary(error) });
        throw error;
      }
      const { to, replyTo, fromName, ...content } = request;
      // A booking email carries the booker's own locale in its props, which wins inside renderEmail.
      const stored = deps.localeFor ? await recipientLocale(deps.localeFor, to) : null;
      const locale = matchLocale(stored) ?? (await deps.defaultLocale?.());
      const rendered = await renderEmail(content, await deps.branding?.(), { locale: locale ?? undefined });
      try {
        const calendar = rendered.calendar ?? (request.template === "workflow" ? request.props.ics : undefined);
        await deps.mailer.send({ from: fromName ? withDisplayName(deps.from, fromName) : deps.from, to, ...(replyTo && { replyTo }), ...rendered, ...(calendar && { calendar }) });
        logger.info("email.sent", { jobId: job.id, template: content.template });
      } catch (error) {
        logger.warn("email.failed", { jobId: job.id, template: content.template, ...errorSummary(error) });
        throw error;
      }
    }
  };
}
