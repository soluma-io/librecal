import { expect, it } from "vitest";
import { collectServerText } from "./testing";

it("collects every sentence-like literal, maps included", () => {
  const texts = collectServerText("lib/i18n/fixtures/actions-sample.ts").map((t) => t.text);
  expect(texts).toEqual(expect.arrayContaining([
    "Sorry, that time was just taken. Please pick another one.",
    "Name is required",
    "Enter the endpoint URL",
    "Use an https:// address",
  ]));
  expect(texts).not.toContain("SLOT_UNAVAILABLE");
  expect(texts).not.toContain("booking.created");
});
