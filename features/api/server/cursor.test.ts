import { describe, expect, it } from "vitest";
import { bookingListQuery, decodeCursor, encodeCursor, locationOf } from "./bookings";
import { cleanAppName } from "./connect";

describe("booking list query (API-009)", () => {
  it("round-trips cursors and refuses junk", () => {
    const start = new Date("2026-10-01T10:00:00.000Z");
    expect(decodeCursor(encodeCursor(start, "b1"))).toEqual({ start, id: "b1" });
    expect(decodeCursor("not-a-cursor")).toBeNull();
    expect(decodeCursor(Buffer.from('["x","y"]').toString("base64url"))).toBeNull();
  });

  it("parses filters", () => {
    const q = bookingListQuery.parse({ from: "2026-10-01T00:00:00Z", status: "pending, accepted", limit: "10" });
    expect(q).toMatchObject({ from: Date.parse("2026-10-01T00:00:00Z"), status: ["pending", "accepted"], limit: 10 });
    expect(bookingListQuery.parse({}).limit).toBe(50);
    expect(bookingListQuery.safeParse({ status: "lost" }).success).toBe(false);
    expect(bookingListQuery.safeParse({ limit: "500" }).success).toBe(false);
    expect(bookingListQuery.safeParse({ from: "yesterday" }).success).toBe(false);
    expect(bookingListQuery.safeParse({ token: "x" }).success).toBe(false);
  });

  it("labels locations, the own meeting server by its name", () => {
    expect(locationOf("meeting_server", "https://m.test/call/abc", "Soluma Meet")).toEqual({ kind: "meeting_server", label: "Soluma Meet", value: "https://m.test/call/abc" });
    expect(locationOf("zoom", null, null)?.label).toBe("Zoom");
    expect(locationOf("phone", "+1", null)?.label).toBe("Phone call");
    expect(locationOf(null, null, null)).toBeNull();
  });
});

describe("app names (API-013)", () => {
  it("keeps one printable line of at most 60 characters", () => {
    expect(cleanAppName("  Soluma\nMail \u0007 ")).toBe("Soluma Mail");
    expect(cleanAppName("x".repeat(80))).toHaveLength(60);
    expect(cleanAppName(42)).toBe("An app");
    expect(cleanAppName("   ")).toBe("An app");
  });
});
