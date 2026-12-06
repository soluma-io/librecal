import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

describe("two-factor messages", () => {
  it("catalogs the server text of the two-factor actions", () => expectServerTextCataloged(["features/account/server/two-factor-actions.ts"], "twoFactor"));
  it("is complete in en and de", () => expectNamespaceComplete("twoFactor"));
});
