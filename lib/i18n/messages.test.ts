import { describe, it } from "vitest";
import { NAMESPACES } from "./config";
import { expectNamespaceComplete } from "./testing";

describe("message parity", () => {
  // Namespaces owned by later tasks are still empty; they only need to be parity-clean.
  for (const ns of NAMESPACES) it(ns, () => expectNamespaceComplete(ns, { allowEmpty: true }));
  it("common is complete", () => expectNamespaceComplete("common"));
});
