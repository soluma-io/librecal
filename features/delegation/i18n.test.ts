import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("delegation messages (INT-020)", () => {
  it("catalogs the server text of the delegation actions, schemas and provider errors", () =>
    expectServerTextCataloged(
      ["features/delegation/server/actions.ts", "features/delegation/server/service.ts", "features/delegation/server/provision.ts", "features/delegation/schemas.ts"],
      "integrations",
    ));
  it("catalogs the errors a delegated connection stores for the admin and the person", () => {
    expectServerTextCataloged(["lib/integrations/delegation.ts"], "integrations");
  });
  it("catalogs the turned-off notice on a person's calendars", () => expectServerTextCataloged(["features/calendars/server/credentials.ts"], "settings"));
  it("is complete in en and de", () => {
    expectNamespaceComplete("integrations");
    expectNamespaceComplete("settings");
  });
});
