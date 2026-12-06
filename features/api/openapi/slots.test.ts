import { describe, expect, it } from "vitest";
import { assertValidDocument, buildOpenApi } from "@/lib/api/openapi";
import { slotsQuery } from "@/features/api/server/slots";
import { fragment } from "./slots";

describe("slots OpenAPI fragment", () => {
  it("builds into a valid document that lists the slot routes", () => {
    const doc = buildOpenApi([fragment], { version: "0.9.0", serverUrl: "https://cal.test" });
    expect(assertValidDocument(doc)).toEqual([]);
    expect(Object.keys((doc as { paths: object }).paths).toSorted()).toEqual(["/api/v1/slots", "/api/v1/slots/reservations", "/api/v1/slots/reservations/{uid}"]);
  });

  it("takes a window of at most 45 days and a known time zone", () => {
    const base = { eventTypeId: "et1", start: "2026-10-05T00:00:00Z" };
    expect(slotsQuery.safeParse({ ...base, end: "2026-11-19T00:00:00Z" }).success).toBe(true);
    expect(slotsQuery.safeParse({ ...base, end: "2026-11-20T00:00:00Z" }).success).toBe(false);
    expect(slotsQuery.safeParse({ ...base, end: "2026-10-04T00:00:00Z" }).success).toBe(false);
    expect(slotsQuery.safeParse({ ...base, end: "2026-10-06T00:00:00Z", timeZone: "Mars/Base" }).success).toBe(false);
    expect(slotsQuery.parse({ ...base, end: "2026-10-06T00:00:00Z" })).toMatchObject({ timeZone: "UTC", explain: "false" });
  });
});
