import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

// Out-of-office has no screen of its own: its messages appear in the editor's limits.
describe("event type messages", () => {
  it("catalogs the server text of the schemas, the actions and out-of-office", () =>
    expectServerTextCataloged(
      ["features/event-types/schemas.ts", "features/event-types/server/actions.ts", "features/out-of-office/schemas.ts"],
      "eventTypes",
    ));
  it("is complete in en and de", () => expectNamespaceComplete("eventTypes"));
});
