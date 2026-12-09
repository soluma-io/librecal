import { describe, expect, it } from "vitest";
import { managedNoticeFor } from "./managed";

describe("a managed copy's notice", () => {
  it("names the URL on Basics, with the locked settings Basics shows", () => {
    expect(managedNoticeFor("basics", [])).toEqual({ kind: "url" });
    expect(managedNoticeFor("basics", ["title", "timing"])).toEqual({ kind: "urlAndFields", fields: ["title"] });
  });

  it("names only the locked settings a section shows, never the URL", () => {
    expect(managedNoticeFor("limits", ["title", "timing", "limits"])).toEqual({ kind: "fields", fields: ["timing", "limits"] });
    // A group spread over sections is named on each of them.
    expect(managedNoticeFor("privacy", ["policies"])).toEqual({ kind: "fields", fields: ["policies"] });
    expect(managedNoticeFor("reschedule", ["policies"])).toEqual({ kind: "fields", fields: ["policies"] });
  });

  it("says a section is the member's own when nothing in it is locked", () => {
    expect(managedNoticeFor("limits", [])).toEqual({ kind: "own" });
    expect(managedNoticeFor("limits", ["title"])).toEqual({ kind: "own" });
    expect(managedNoticeFor("webhooks", ["policies"])).toEqual({ kind: "own" });
    expect(managedNoticeFor(null, ["policies"])).toEqual({ kind: "own" });
  });
});
