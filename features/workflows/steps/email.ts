import { eq } from "drizzle-orm";
import { user } from "@/db/schema";
import type { WorkflowStepConfig } from "@/db/schema/automation";
import { hostBookingUrl } from "@/features/bookings/booking-link";
import { bookingPagePath } from "@/features/bookings/server/booking-path";
import { answerList, bookingIcs, manageUrl, replyToFor } from "@/features/bookings/server/notifications";
import type { AttendeeRow, BookingDetails } from "@/features/bookings/server/service";
import { prefers12Hour } from "@/lib/format";
import { stableJobId } from "@/lib/jobs/job-id";
import type { EmailRequest } from "@/lib/jobs/queues";
import { errorSummary, logger } from "@/lib/logger";
import { renderSubject, renderTemplate, type TemplateContext } from "../render";
import { answersByKey, formEmail, nameParts, templateContext } from "./context";
import type { StepDeps, StepRunner, StepSubject } from "./types";

type EmailConfig = Extract<WorkflowStepConfig, { subject: string }>;

type Links = { booker: Partial<TemplateContext>; host: Partial<TemplateContext> };

/**
 * Per-audience links (NTF-005): the booker gets working cancel/reschedule links (their manage
 * token, sealed on the booking); hosts get the booking on their Bookings page; guests only the read-only page.
 */
async function linksFor(deps: StepDeps, details: BookingDetails): Promise<Links> {
  const b = details.booking;
  const dashboard = hostBookingUrl(deps.appUrl, b.uid);
  const host = { bookingUrl: dashboard, cancelUrl: dashboard, rescheduleUrl: dashboard };
  let token: string | null = null;
  try {
    token = b.manageTokenSealed && deps.cipher ? deps.cipher.decrypt(b.manageTokenSealed, b.id) : null;
  } catch (error) {
    logger.warn("workflow.token_unreadable", { bookingId: b.id, ...errorSummary(error) });
  }
  if (!token) return { booker: {}, host };
  const manage = manageUrl(deps.appUrl, b.uid, token);
  const policy = details.eventType;
  const path = policy.disableRescheduling || b.recurringSeriesId ? null : await bookingPagePath(deps.db, b.eventTypeId, b.organizerId);
  return {
    booker: {
      bookingUrl: manage,
      cancelUrl: policy.disableCancelling ? "" : manage,
      rescheduleUrl: path ? `${deps.appUrl}${path}?reschedule=${encodeURIComponent(b.uid)}&token=${encodeURIComponent(token)}` : "",
    },
    host,
  };
}

/** `replyTo` (Soluma): the other party of the booking (see replyToFor). */
type Recipient = { to: string; locale: string; timeZone: string; hour12: boolean; ctx: Partial<TemplateContext>; replyTo?: string; viewer?: AttendeeRow };

/**
 * Recipients with their own view of the booking: attendees see their own name and answers only
 * (seats never learn about each other, guests never see the booker's answers, EVT-012).
 */
function recipientsFor(config: EmailConfig, details: BookingDetails, links: Links): Recipient[] {
  const seated = details.eventType.seatsPerSlot !== null;
  const host = { locale: details.host.locale, timeZone: details.host.timeZone, hour12: details.host.timeFormat === 12 };
  const people = details.attendees.filter((a) => !a.isGuest);
  const hostCtx: Partial<TemplateContext> = {
    ...links.host,
    ...(seated && { attendeeName: people.map((a) => a.name).join(", "), ...nameParts(""), attendeeEmail: "", answers: [], answersByKey: {} }),
  };
  // Host-side mail replies to the booker; seated events have no single booker, so no Reply-To there.
  const booker = seated ? undefined : people[0];
  if (config.recipient === "host") {
    // Every host of a collective booking, each in their own settings (TEAM-004).
    const hosts = details.hosts?.length ? details.hosts : [details.host];
    return hosts.map((h) => ({ to: h.email, locale: h.locale, timeZone: h.timeZone, hour12: h.timeFormat === 12, ctx: hostCtx, ...replyToFor("host", h.email, details.host, booker) }));
  }
  // A fixed address is outside the booking: no tokenized links, no dashboard.
  if (config.recipient === "address" && config.address)
    return [{ to: config.address, ...host, ctx: { ...hostCtx, bookingUrl: "", cancelUrl: "", rescheduleUrl: "" }, ...replyToFor("host", config.address, details.host, booker) }];
  return details.attendees.map((a) => ({
    to: a.email,
    ...replyToFor("attendee", a.email, details.host, undefined, details.eventType.hideOrganizerEmail),
    locale: a.locale,
    timeZone: a.timeZone,
    hour12: prefers12Hour(a.locale),
    viewer: a,
    ctx: {
      // Only the booker holds the manage token; seats have their own tokens (not sealed).
      ...(!a.isGuest && !seated ? links.booker : {}),
      attendeeName: a.isGuest ? a.email : a.name,
      ...nameParts(a.isGuest ? a.email : a.name, a.isGuest ? undefined : a),
      attendeeEmail: a.email,
      answers: a.isGuest ? [] : seated ? answerList(details, a.responses) : answerList(details),
      answersByKey: a.isGuest ? {} : seated ? answersByKey(details, a.responses) : answersByKey(details),
    },
  }));
}

/** A form submission has no booking: the submitter is the first email answer, the host is the form's owner. */
async function formRecipients(config: EmailConfig, subject: Extract<StepSubject, { kind: "form" }>, deps: StepDeps): Promise<Recipient[]> {
  const none = { bookingUrl: "", cancelUrl: "", rescheduleUrl: "" };
  if (config.recipient === "address") return config.address ? [{ to: config.address, locale: "en", timeZone: "UTC", hour12: false, ctx: none }] : [];
  if (config.recipient === "attendees") {
    const to = formEmail(subject);
    return to ? [{ to, locale: "en", timeZone: "UTC", hour12: false, ctx: none }] : [];
  }
  const [owner] = await deps.db.select().from(user).where(eq(user.id, subject.form.ownerUserId));
  return owner ? [{ to: owner.email, locale: owner.locale, timeZone: owner.timeZone, hour12: owner.timeFormat === 12, ctx: none }] : [];
}

export const runEmailStep: StepRunner = async (step, subject, run, deps) => {
  const config = step.config as EmailConfig;
  const ctx = templateContext(subject, deps.appUrl);
  const recipients = subject.kind === "booking" ? recipientsFor(config, subject.details, await linksFor(deps, subject.details)) : await formRecipients(config, subject, deps);
  for (const r of recipients) {
    const prefs = { locale: r.locale, timeZone: r.timeZone, hour12: r.hour12 };
    const mine = { ...ctx, ...r.ctx };
    const ics =
      config.attachIcs && subject.kind === "booking" && subject.details.booking.status !== "cancelled"
        ? { method: "REQUEST" as const, content: bookingIcs(subject.details, "REQUEST", deps.appUrl, (deps.now ?? Date.now)(), { viewer: r.viewer, anonymous: Boolean(r.viewer && subject.details.eventType.hideOrganizerEmail) }) }
        : undefined;
    const email: EmailRequest = {
      to: r.to,
      ...(config.senderName && { fromName: config.senderName }),
      ...(r.replyTo && { replyTo: r.replyTo }),
      template: "workflow",
      props: { subject: renderSubject(config.subject, mine, prefs), body: renderTemplate(config.body, mine, prefs), bookingUrl: mine.bookingUrl || ctx.bookingUrl || deps.appUrl, ...(ics && { ics }) },
    };
    await deps.enqueueEmail(email, stableJobId(`workflow-email:${run.jobId}:${r.to}`));
  }
  return { next: "now" };
};
