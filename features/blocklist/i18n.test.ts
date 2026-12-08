import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("blocklist messages (ADM-015)", () => {
  it("catalogs the server text of the schemas and actions", () =>
    expectServerTextCataloged(["features/blocklist/schemas.ts", "features/blocklist/server/actions.ts"], "blocklist"));
  it("is complete in en and de", () => expectNamespaceComplete("blocklist"));
});
