import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("routing form messages", () => {
  it("catalogs the server text of the schemas and actions", () =>
    expectServerTextCataloged(
      ["features/routing-forms/schemas.ts", "features/routing-forms/server/actions.ts", "features/routing-forms/server/preview-actions.ts"],
      "routingForms",
    ));
  it("is complete in en and de", () => expectNamespaceComplete("routingForms"));
});
