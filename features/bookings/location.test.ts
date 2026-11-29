import { describe, expect, it } from "vitest";
import { publicLocationLabel, resolveLocation } from "./location";

const opts = { jitsiBaseUrl: "https://meet.jit.si", eventSlug: "intro" };

describe("own meeting server location (INT-016)", () => {
  it("leaves the link empty at booking time: calendar sync makes the room", () => {
    expect(resolveLocation([{ kind: "meeting_server", value: null }] as never, {}, opts)).toEqual({ kind: "meeting_server", value: null });
  });

  it("shows the configured name, else a generic one", () => {
    const loc = { kind: "meeting_server", value: null } as never;
    expect(publicLocationLabel(loc, "Team Meet")).toBe("Team Meet");
    expect(publicLocationLabel(loc)).toBe("Video call");
  });
});
