import { describe, it } from "vitest";
import { expectNamespaceComplete } from "@/lib/i18n/testing";

// The shell has no server actions of its own, so there is no server text to catalog here.
describe("shell and ui messages", () => {
  it("shell is complete in en and de", () => expectNamespaceComplete("shell"));
  it("ui is complete in en and de", () => expectNamespaceComplete("ui"));
});
