import { describe, expect, it } from "vitest";
import { slugSchema } from "@/features/event-types/schemas";
import { takeoverSlug } from "./managed";

describe("takeoverSlug", () => {
  it("appends -personal, then -personal-2 and so on", () => {
    expect(takeoverSlug("intro", new Set())).toBe("intro-personal");
    expect(takeoverSlug("intro", new Set(["intro-personal"]))).toBe("intro-personal-2");
    expect(takeoverSlug("intro", new Set(["intro-personal", "intro-personal-2"]))).toBe("intro-personal-3");
  });

  it("truncates a long base so the result is a valid slug of at most 64 characters", () => {
    const long = "a".repeat(63);
    const first = takeoverSlug(long, new Set());
    expect(first.length).toBeLessThanOrEqual(64);
    expect(slugSchema.safeParse(first).success).toBe(true);
    const second = takeoverSlug(long, new Set([first]));
    expect(second).not.toBe(first);
    expect(second.length).toBeLessThanOrEqual(64);
    expect(slugSchema.safeParse(second).success).toBe(true);
  });
});
