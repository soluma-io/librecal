import { describe, it } from "vitest";
import { expectNamespaceComplete, expectServerTextCataloged } from "@/lib/i18n/testing";

// Sign-in has no server actions: Better Auth sends the text. The API errors our own hooks raise live in lib/auth/auth.ts.
describe("auth messages", () => {
  it("catalogs the sentences lib/auth/auth.ts sends back", () => expectServerTextCataloged(["lib/auth/auth.ts"], "auth"));
  it("is complete in en and de", () => expectNamespaceComplete("auth"));
});
