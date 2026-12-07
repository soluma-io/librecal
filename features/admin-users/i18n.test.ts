import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("admin messages", () => {
  it("catalogs the server text of the instance and user administration schemas and actions", () =>
    expectServerTextCataloged(
      [
        "features/instance/schemas.ts",
        "features/instance/server/actions.ts",
        "features/admin-users/server/actions.ts",
        "features/admin-users/schemas.ts",
        "features/admin-users/server/invite-actions.ts",
        "features/admin-users/server/invitations.ts",
      ],
      "admin",
    ));
  it("is complete in en and de", () => expectNamespaceComplete("admin"));
});
