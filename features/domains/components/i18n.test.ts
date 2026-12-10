import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("domains messages (ADR-0023, Stage 7)", () => {
  it("catalogs the server text of the actions and the service's refusals", () =>
    expectServerTextCataloged(["features/domains/server/actions.ts", "features/domains/server/service.ts"], "domains"));
  it("is complete in en and de", () => expectNamespaceComplete("domains"));
});
