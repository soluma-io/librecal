import type { Job } from "pg-boss";
import type { EmailBranding } from "@/features/instance/email-branding";
import type { MailSender } from "@/features/mail/server/mailers";
import type { Cipher } from "@/lib/crypto/encryption";
import { fromHeader } from "@/lib/email/sender";
import { renderEmail } from "@/lib/email/templates";
import type { Mailer } from "@/lib/email/transport";
import type { Locale } from "@/lib/i18n/config";
import { recipientLocale } from "@/lib/i18n/recipient";
import { matchLocale } from "@/lib/i18n/resolve";
import { emailJobPayload, openEmail } from "@/lib/jobs/queues";
import { errorSummary, logger } from "@/lib/logger";

/**
 * Consumer for `email.send` (NTF-001). Throwing marks the job failed so pg-boss retries it with
 * exponential backoff; after the retry limit it moves to the dead-letter queue, which is how
 * failures are recorded.
 */
export function createEmailSendHandler(deps: {
  mailer: Mailer;
  from: string;
  cipher: Cipher;
  /**
   * The transport and sender of the job's organization (ADR-0023): its own SMTP server, or the
   * shared one with its name. Default: `mailer` and `from` as they are.
   */
  mailerFor?: () => Promise<MailSender>;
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
      let sender: MailSender;
      try {
        sender = deps.mailerFor ? await deps.mailerFor() : { mailer: deps.mailer, from: deps.from };
      } catch (error) {
        // An organization's own SMTP settings that don't open: fail (and retry) rather than send
        // through the shared server under the wrong identity.
        logger.error("email.sender_unavailable", { jobId: job.id, template: content.template, ...errorSummary(error) });
        throw error;
      }
      try {
        const calendar = rendered.calendar ?? (request.template === "workflow" ? request.props.ics : undefined);
        await sender.mailer.send({ from: fromHeader({ ...sender, fromName }), to, ...(replyTo && { replyTo }), ...rendered, ...(calendar && { calendar }) });
        logger.info("email.sent", { jobId: job.id, template: content.template });
      } catch (error) {
        logger.warn("email.failed", { jobId: job.id, template: content.template, ...errorSummary(error) });
        throw error;
      }
    }
  };
}
