import { describe, expect, it } from "vitest";
import type { DeliveryFacts } from "../overview";
import { lastText, triggerNames } from "./list-text";

const NOW = Date.parse("2026-09-30T12:00:00Z");
const fact = (over: Partial<DeliveryFacts>): DeliveryFacts => ({
  status: "success",
  attempts: 1,
  responseStatus: 200,
  error: null,
  createdAt: new Date(NOW - 2 * 60_000),
  ...over,
});

describe("triggerNames", () => {
  it("names triggers without their Booking prefix or note", () => {
    expect(triggerNames(["BOOKING_CREATED", "BOOKING_REQUESTED", "BOOKING_CANCELLED", "MEETING_ENDED"])).toBe("Created, Requested, Cancelled, Meeting ended");
  });
  it("leaves out what is not subscribable", () => {
    expect(triggerNames(["PING", "FORM_SUBMITTED"])).toBe("Routing form submitted");
  });
});

describe("lastText", () => {
  it("says Never without deliveries", () => {
    expect(lastText([], NOW)).toBe("Never");
  });
  it("gives the latest response and its age", () => {
    expect(lastText([fact({}), fact({ responseStatus: 500, status: "failed" })], NOW)).toBe("Last: 200, 2 min ago");
  });
  it("says no response when the endpoint never answered", () => {
    expect(lastText([fact({ status: "failed", responseStatus: null })], NOW)).toBe("Last: no response, 2 min ago");
  });
  it("says Queued while only untried deliveries exist", () => {
    expect(lastText([fact({ status: "pending", attempts: 0, responseStatus: null })], NOW)).toBe("Queued");
  });
});
