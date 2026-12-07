import { describe, expect, it } from "vitest";
import { isProtectedPath } from "./protected-paths";

describe("isProtectedPath", () => {
  it.each(["/home", "/calendars", "/settings", "/admin/users", "/event-types/new", "/availability", "/bookings", "/teams", "/teams/t1", "/routing-forms/f1"])(
    "%s needs a session",
    (path) => expect(isProtectedPath(path)).toBe(true),
  );

  // A person who took `home` or `calendars` as a username before 0.13 keeps public event pages.
  it.each(["/", "/ada", "/ada/intro", "/home/intro", "/calendars/intro", "/homepage", "/login", "/team/acme", "/booking/abc"])(
    "%s is public",
    (path) => expect(isProtectedPath(path)).toBe(false),
  );
});
