import nodemailer from "nodemailer";
import type { Env } from "@/lib/env";

export type CalendarPart = { method: "REQUEST" | "CANCEL" | "PUBLISH"; content: string };

export type OutgoingEmail = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  /** iCalendar invitation, sent as a text/calendar part so clients show accept/update UI. */
  calendar?: CalendarPart;
  /** Extra headers, e.g. X-Meetpad-Booking (INT-019). */
  headers?: Record<string, string>;
  /**
   * Reply-To (Soluma): mail goes out from a no-reply sender, so a reply reaches the other party of
   * the booking (the host, or the invitee) instead. Unset for account mail.
   */
  replyTo?: string;
};

/** Minimal mail-sending port so jobs can be tested without SMTP. */
export type Mailer = { send(email: OutgoingEmail): Promise<void> };

/** A mailer with its own SMTP connection settings, which can be let go of when replaced. */
export type ClosableMailer = Mailer & { close(): void };

export type SmtpSettings = { host: string; port: number; secure: boolean; user?: string; password?: string };

/** A nodemailer SMTP transport behind the Mailer port. */
export function createSmtpTransport(settings: SmtpSettings): ClosableMailer {
  const transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: settings.user ? { user: settings.user, pass: settings.password } : undefined,
  });
  return {
    async send({ calendar, ...email }) {
      await transporter.sendMail({
        ...email,
        ...(calendar && {
          icalEvent: { method: calendar.method, filename: "invite.ics", content: calendar.content },
        }),
      });
    },
    close: () => transporter.close(),
  };
}

/** The server's shared transport, from SMTP_*. */
export function createSmtpMailer(
  env: Pick<Env, "SMTP_HOST" | "SMTP_PORT" | "SMTP_SECURE" | "SMTP_USER" | "SMTP_PASSWORD">,
): ClosableMailer {
  return createSmtpTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_SECURE, user: env.SMTP_USER, password: env.SMTP_PASSWORD });
}
