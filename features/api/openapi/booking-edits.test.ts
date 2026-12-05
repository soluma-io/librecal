import { describe, expect, it } from "vitest";
import { apiGuestsInput, apiLocationInput } from "@/features/api/server/booking-edits";
import { assertValidDocument, buildOpenApi } from "@/lib/api/openapi";
import { fragment } from "./booking-edits";

describe("booking edits OpenAPI fragment", () => {
  it("builds into a valid document with both routes under bookings:create", () => {
    const doc = buildOpenApi([fragment], { version: "0.9.0", serverUrl: "https://cal.test" }) as { paths: Record<string, Record<string, { security?: unknown }>> };
    expect(assertValidDocument(doc)).toEqual([]);
    expect(Object.keys(doc.paths).toSorted()).toEqual(["/api/v1/bookings/{uid}/guests", "/api/v1/bookings/{uid}/location"]);
    expect(Object.keys(doc.paths["/api/v1/bookings/{uid}/location"])).toEqual(["patch"]);
    expect(Object.keys(doc.paths["/api/v1/bookings/{uid}/guests"])).toEqual(["post"]);
    expect(JSON.stringify(doc)).toContain("bookings:create");
  });

  it("accepts an event type location or a free one, and refuses anything else", () => {
    expect(apiLocationInput.safeParse({ index: 1, phone: "+1 415 555 0100" }).data).toEqual({ index: 1, phone: "+14155550100" });
    expect(apiLocationInput.safeParse({ kind: "link", value: "https://meet.example.com/x" }).success).toBe(true);
    expect(apiLocationInput.safeParse({ kind: "in_person", value: "Main St 1" }).success).toBe(true);
    expect(apiLocationInput.safeParse({ kind: "link", value: "http://meet.example.com/x" }).success).toBe(false);
    expect(apiLocationInput.safeParse({ kind: "zoom", value: "x" }).success).toBe(false);
    expect(apiLocationInput.safeParse({ kind: "in_person", value: "x".repeat(501) }).success).toBe(false);
    expect(apiLocationInput.safeParse({ index: 0, kind: "link", value: "https://x.test" }).success).toBe(false);
  });

  it("takes 1 to 10 lower-cased guest emails", () => {
    expect(apiGuestsInput.parse({ emails: [" Ada@Example.com "] })).toEqual({ emails: ["ada@example.com"] });
    expect(apiGuestsInput.safeParse({ emails: [] }).success).toBe(false);
    expect(apiGuestsInput.safeParse({ emails: Array.from({ length: 11 }, (_, i) => `g${i}@example.com`) }).success).toBe(false);
    expect(apiGuestsInput.safeParse({ emails: ["not an email"] }).success).toBe(false);
  });
});
