import { describe, expect, it } from "vitest";
import { assertValidDocument, buildOpenApi } from "@/lib/api/openapi";
import { fragment, oooResponse, scheduleResponse } from "./schedules";

describe("schedules OpenAPI fragment", () => {
  it("builds into a valid document with every route", () => {
    const doc = buildOpenApi([fragment], { version: "0.9.0", serverUrl: "https://cal.test" });
    expect(assertValidDocument(doc)).toEqual([]);
    expect(Object.keys((doc as { paths: object }).paths)).toEqual([
      "/api/v1/schedules",
      "/api/v1/schedules/{id}",
      "/api/v1/ooo",
      "/api/v1/ooo/{id}",
      "/api/v1/me/booking-limits",
    ]);
  });

  it("describes a schedule and an entry as the services return them", () => {
    expect(scheduleResponse.safeParse({ id: "s1", name: "Work", timeZone: "UTC", isDefault: true, rules: [{ weekday: 1, start: "09:00", end: "17:00" }], overrides: [{ date: "2026-10-05", ranges: [] }] }).success).toBe(true);
    expect(oooResponse.safeParse({ id: "o1", userId: "u1", startDate: "2026-10-05", endDate: "2026-10-06", startAt: "2026-10-05T00:00:00.000Z", endAt: "2026-10-07T00:00:00.000Z", reason: "vacation", notes: null, forwardToUserId: null, forwardToName: null, createdByName: null }).success).toBe(true);
  });
});
