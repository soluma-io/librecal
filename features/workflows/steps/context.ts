import { answerList, manageUrl } from "@/features/bookings/server/notifications";
import type { TemplateContext } from "../render";
import type { StepSubject } from "./types";

/** The answers a filter step can test: booking answers or form answers, plus a few fixed facts. */
export function facts(subject: StepSubject): Record<string, string | string[] | number> {
  if (subject.kind === "form") return { ...subject.response.answers };
  const { details } = subject;
  const answers: Record<string, string | string[] | number> = {};
  for (const [key, value] of Object.entries(details.booking.responses)) answers[key] = typeof value === "boolean" ? (value ? "true" : "false") : value;
  const booker = details.attendees.find((a) => !a.isGuest) ?? details.attendees[0];
  return { ...answers, attendee_email: booker?.email ?? "", event_type_slug: details.eventType.slug };
}

/** First answer to an `email`-typed field of the form, "" when none. */
export function formEmail(subject: Extract<StepSubject, { kind: "form" }>): string {
  for (const field of subject.form.fields) {
    if (field.type !== "email") continue;
    const answer = subject.response.answers[field.key];
    if (typeof answer === "string" && answer.trim()) return answer.trim().toLowerCase();
  }
  return "";
}

export function templateContext(subject: StepSubject, appUrl: string): TemplateContext {
  if (subject.kind === "form") {
    const at = subject.response.createdAt.getTime();
    return {
      eventName: subject.form.name,
      hostName: "",
      attendeeName: "",
      attendeeEmail: formEmail(subject),
      start: at,
      end: at,
      location: null,
      bookingUrl: appUrl,
      cancelUrl: "",
      rescheduleUrl: "",
      answers: subject.form.fields
        .filter((f) => subject.response.answers[f.key] !== undefined && subject.response.answers[f.key] !== "")
        .map((f) => {
          const v = subject.response.answers[f.key];
          return { label: f.label, value: Array.isArray(v) ? v.join(", ") : String(v) };
        }),
    };
  }
  const { details } = subject;
  const booker = details.attendees.find((a) => !a.isGuest) ?? details.attendees[0];
  return {
    eventName: details.booking.title,
    hostName: details.host.name,
    attendeeName: booker?.name ?? "",
    attendeeEmail: booker?.email ?? "",
    start: details.booking.startAt.getTime(),
    end: details.booking.endAt.getTime(),
    location: details.booking.locationValue,
    bookingUrl: manageUrl(appUrl, details.booking.uid),
    cancelUrl: "",
    rescheduleUrl: "",
    answers: answerList(details),
  };
}
