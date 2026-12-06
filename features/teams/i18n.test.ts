import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("teams messages", () => {
  it("catalogs the server text of the team schemas, actions, invitations and the CSV reader", () =>
    expectServerTextCataloged(
      [
        "features/teams/schemas.ts",
        "features/teams/server/actions.ts",
        "features/teams/server/invite-actions.ts",
        "features/teams/server/invites.ts",
        "features/teams/invites.ts",
      ],
      "teams",
    ));
  it("is complete in en and de", () => expectNamespaceComplete("teams"));
});
