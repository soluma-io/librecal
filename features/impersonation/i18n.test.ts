import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("impersonation messages (ADM-016)", () => {
  it("catalogs the server text of the impersonation schemas and actions", () =>
    expectServerTextCataloged(["features/impersonation/schemas.ts", "features/impersonation/server/actions.ts"], "impersonation"));
  it("is complete in en and de", () => expectNamespaceComplete("impersonation"));
});
