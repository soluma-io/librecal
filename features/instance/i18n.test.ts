import { describe, it } from "vitest";
import { expectNamespaceComplete } from "@/lib/i18n/testing";

// Emails are rendered by the worker, outside React; their texts live in the `email` namespace.
describe("email messages", () => {
  it("email is complete in en and de", () => expectNamespaceComplete("email"));
});
