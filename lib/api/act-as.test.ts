import { describe, expect, it } from "vitest";
import { actAsHeader } from "./act-as";

const headers = (init: Record<string, string>) => new Headers(init);

describe("actAsHeader", () => {
  it("reads Meetpad-Act-As", () => {
    expect(actAsHeader(headers({ "Meetpad-Act-As": "ada@example.com" }))).toBe("ada@example.com");
  });

  it("still accepts the LibreCal-Act-As header of LibreCal 0.11 clients", () => {
    expect(actAsHeader(headers({ "LibreCal-Act-As": "ada@example.com" }))).toBe("ada@example.com");
  });

  it("prefers Meetpad-Act-As when both are sent", () => {
    expect(actAsHeader(headers({ "Meetpad-Act-As": "ada@example.com", "LibreCal-Act-As": "bob@example.com" }))).toBe("ada@example.com");
  });

  it("is null without either header", () => {
    expect(actAsHeader(headers({}))).toBeNull();
  });
});
