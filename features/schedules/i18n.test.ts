import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("availability messages", () => {
  it("catalogs the server text of the schedule schemas and the schedule and out-of-office actions", () =>
    expectServerTextCataloged(
      ["features/schedules/schemas.ts", "features/schedules/server/actions.ts", "features/out-of-office/server/actions.ts"],
      "availability",
    ));
  it("is complete in en and de", () => expectNamespaceComplete("availability"));
});
