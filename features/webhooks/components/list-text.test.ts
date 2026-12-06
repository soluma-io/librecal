import { describe, expect, it } from "vitest";
import { translator } from "@/lib/i18n/translator";
import { type DeliveryFacts, sayIn } from "../overview";
import { lastText, triggerList } from "./list-text";
import { type TriggerT, triggerNames } from "./trigger-text";

const NOW = Date.parse("2026-09-30T12:00:00Z");
const say = sayIn("en");
const fact = (over: Partial<DeliveryFacts>): DeliveryFacts => ({
  status: "success",
  attempts: 1,
  responseStatus: 200,
  error: null,
  createdAt: new Date(NOW - 2 * 60_000),
  ...over,
});
const names = (locale: "en" | "de", group: "triggers" | "triggerLog" | "triggerShort") => {
  const tr = translator(locale, "automation");
  const t: TriggerT = (key) => tr(`webhooks.${key}`);
  return triggerNames(t, group);
};

describe("triggerList", () => {
  it("names triggers without their Booking prefix or note", () => {
    expect(triggerList(["BOOKING_CREATED", "BOOKING_REQUESTED", "BOOKING_CANCELLED", "MEETING_ENDED"], names("en", "triggerShort"))).toBe("Created, Requested, Cancelled, Meeting ended");
  });
  it("leaves out what is not subscribable", () => {
    expect(triggerList(["PING", "FORM_SUBMITTED"], names("en", "triggerShort"))).toBe("Routing form submitted");
  });
  it("speaks German", () => {
    expect(triggerList(["BOOKING_CREATED", "BOOKING_CANCELLED"], names("de", "triggerShort"))).toBe("Erstellt, Abgesagt");
  });
});

describe("triggerNames", () => {
  it("keeps the English checkbox and log labels as they were", () => {
    expect(names("en", "triggers").BOOKING_REQUESTED).toBe("Booking requested (needs confirmation)");
    expect(names("en", "triggerLog").BOOKING_REQUESTED).toBe("Booking requested");
  });
});

describe("lastText", () => {
  it("says Never without deliveries", () => {
    expect(lastText([], NOW, say)).toBe("Never");
  });
  it("gives the latest response and its age", () => {
    expect(lastText([fact({}), fact({ responseStatus: 500, status: "failed" })], NOW, say)).toBe("Last: 200, 2 min ago");
  });
  it("says no response when the endpoint never answered", () => {
    expect(lastText([fact({ status: "failed", responseStatus: null })], NOW, say)).toBe("Last: no response, 2 min ago");
  });
  it("says Queued while only untried deliveries exist", () => {
    expect(lastText([fact({ status: "pending", attempts: 0, responseStatus: null })], NOW, say)).toBe("Queued");
  });
  it("speaks German", () => {
    expect(lastText([fact({ responseStatus: null, status: "failed" })], NOW, sayIn("de"))).toBe("Zuletzt: keine Antwort, vor 2 Min.");
  });
});
