import { describe, expect, it } from "vitest";
import { cancelReasonRequired, missingCancelReason } from "./cancel-reason";

describe("cancelReasonRequired", () => {
  it.each([
    ["none", "attendee", false],
    ["none", "host", false],
    ["attendee", "attendee", true],
    ["attendee", "host", false],
    ["host", "attendee", false],
    ["host", "host", true],
    ["both", "attendee", true],
    ["both", "host", true],
  ] as const)("%s asks the %s: %s", (setting, by, expected) => {
    expect(cancelReasonRequired(setting, by)).toBe(expected);
  });

  it("never asks a system cancellation", () => {
    expect(cancelReasonRequired("both", "system")).toBe(false);
  });

  it("treats a missing setting as none", () => {
    expect(cancelReasonRequired(undefined, "attendee")).toBe(false);
    expect(cancelReasonRequired(null, "host")).toBe(false);
  });
});

describe("missingCancelReason", () => {
  it("counts an empty or blank reason as missing when one is required", () => {
    expect(missingCancelReason("both", "host", undefined)).toBe(true);
    expect(missingCancelReason("both", "host", "")).toBe(true);
    expect(missingCancelReason("attendee", "attendee", "   \n")).toBe(true);
    expect(missingCancelReason("attendee", "attendee", "Ill")).toBe(false);
  });

  it("never asks the side the event type does not", () => {
    expect(missingCancelReason("attendee", "host", undefined)).toBe(false);
    expect(missingCancelReason("none", "attendee", "")).toBe(false);
  });
});
