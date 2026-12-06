import { describe, it } from "vitest";
import { expectNamespaceComplete } from "@/lib/i18n/testing";

describe("embed messages", () => {
  it("is complete in en and de", () => expectNamespaceComplete("embed"));
});
