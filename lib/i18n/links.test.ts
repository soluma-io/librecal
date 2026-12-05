import { expect, it } from "vitest";
import { withLangParam } from "./links";

it("adds ?lang", () => expect(withLangParam("/alice/intro", "de")).toBe("/alice/intro?lang=de"));
it("appends to an existing query", () => expect(withLangParam("/alice?embed=1", "de")).toBe("/alice?embed=1&lang=de"));
it("keeps the hash", () => expect(withLangParam("/alice#x", "de")).toBe("/alice?lang=de#x"));
it("leaves null and unsupported values", () => {
  expect(withLangParam("/alice", null)).toBe("/alice");
  expect(withLangParam("/alice", "xx")).toBe("/alice");
});
it("leaves external and protocol-relative hrefs", () => {
  expect(withLangParam("https://other.example/x", "de")).toBe("https://other.example/x");
  expect(withLangParam("//other.example/x", "de")).toBe("//other.example/x");
});
