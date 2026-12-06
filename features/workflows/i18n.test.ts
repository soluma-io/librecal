import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("workflow messages", () => {
  it("catalogs the server text of the workflow schemas and actions", () =>
    expectServerTextCataloged(["features/workflows/schemas.ts", "features/workflows/server/actions.ts"], "automation"));
  it("is complete in en and de", () => expectNamespaceComplete("automation"));
});
