import { describe, expect, it } from "vitest";
import { customHeadersSchema } from "./headers";

describe("customHeadersSchema", () => {
  it("accepts an ordinary header", () => {
    expect(customHeadersSchema.safeParse({ "X-Api-Key": "k" }).success).toBe(true);
  });

  it("refuses more than 10 headers", () => {
    const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`X-H-${i}`, "v"]));
    expect(customHeadersSchema.safeParse(many).success).toBe(false);
  });

  it.each([
    "Host",
    "host",
    "Content-Length",
    "Content-Type",
    "Transfer-Encoding",
    "Connection",
    "User-Agent",
    "Keep-Alive",
    "Upgrade",
    "TE",
    "Trailer",
    "Expect",
    "Proxy-Authorization",
    "X-OpenCalendar-Signature",
    "x-opencalendar-event",
    "X-OpenCalendar-Delivery",
    "X-Meetpad-Signature",
    "x-meetpad-event",
    "X-Meetpad-Delivery",
    "X-Meetpad-Anything",
  ])("refuses the name %s", (name) => {
    expect(customHeadersSchema.safeParse({ [name]: "v" }).success).toBe(false);
  });

  it("refuses CR, LF and NUL in values, and over-long values", () => {
    for (const value of ["a\r\nb", "a\nb", "a\0b", "x".repeat(1025)]) expect(customHeadersSchema.safeParse({ "X-A": value }).success).toBe(false);
  });

  it("refuses names with a space or over 64 characters", () => {
    expect(customHeadersSchema.safeParse({ "X Bad": "v" }).success).toBe(false);
    expect(customHeadersSchema.safeParse({ [`X${"a".repeat(64)}`]: "v" }).success).toBe(false);
  });

  it("refuses two spellings of one name", () => {
    expect(customHeadersSchema.safeParse({ "X-A": "1", "x-a": "2" }).success).toBe(false);
  });
});
