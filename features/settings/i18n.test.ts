import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("settings messages", () => {
  it("catalogs the server text of the settings, calendar, app and account schemas and actions", () =>
    expectServerTextCataloged(
      [
        "features/settings/schemas.ts",
        "features/settings/server/actions.ts",
        "features/calendars/server/actions.ts",
        "features/api/server/actions.ts",
        "features/account/server/actions.ts",
      ],
      "settings",
    ));
  it("is complete in en and de", () => expectNamespaceComplete("settings"));
});
