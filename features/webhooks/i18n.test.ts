import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("webhook messages", () => {
  it("catalogs the server text of the webhook actions, the URL check and the schemas", () =>
    expectServerTextCataloged(
      [
        "features/webhooks/server/actions.ts",
        "features/webhooks/server/team-actions.ts",
        "features/webhooks/server/url.ts",
        "features/webhooks/server/service.ts",
      ],
      "automation",
    ));
  it("is complete in en and de", () => expectNamespaceComplete("automation"));
});
