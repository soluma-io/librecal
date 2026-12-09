import { describe, expect, it } from "vitest";
import { joinName, nameParts, splitFullName } from "./booker-name";

describe("splitFullName (EVT-009)", () => {
  it("splits on the first space and keeps the rest as the last name", () => {
    expect(splitFullName("Ada Lovelace")).toEqual({ firstName: "Ada", lastName: "Lovelace" });
    expect(splitFullName("Ada King Lovelace")).toEqual({ firstName: "Ada", lastName: "King Lovelace" });
  });

  it("trims and copes with one word, extra spaces and nothing", () => {
    expect(splitFullName("  Ada  ")).toEqual({ firstName: "Ada", lastName: "" });
    expect(splitFullName(" Ada   Lovelace ")).toEqual({ firstName: "Ada", lastName: "Lovelace" });
    expect(splitFullName(undefined)).toEqual({ firstName: "", lastName: "" });
    expect(splitFullName("")).toEqual({ firstName: "", lastName: "" });
  });
});

describe("nameParts", () => {
  it("prefers the given parts over the full name", () => {
    expect(nameParts({ name: "Grace Hopper", firstName: "Ada", lastName: "Lovelace" })).toEqual({ firstName: "Ada", lastName: "Lovelace" });
    expect(nameParts({ name: "Grace Hopper", firstName: "Ada" })).toEqual({ firstName: "Ada", lastName: "" });
    expect(nameParts({ lastName: "Lovelace" })).toEqual({ firstName: "", lastName: "Lovelace" });
  });

  it("splits the full name when no part is given", () => {
    expect(nameParts({ name: "Grace Hopper", firstName: null, lastName: null })).toEqual({ firstName: "Grace", lastName: "Hopper" });
    expect(nameParts({})).toEqual({ firstName: "", lastName: "" });
  });
});

describe("joinName", () => {
  it("joins the parts with one space and skips an empty one", () => {
    expect(joinName({ firstName: " Ada ", lastName: "Lovelace" })).toBe("Ada Lovelace");
    expect(joinName({ firstName: "Ada", lastName: "" })).toBe("Ada");
  });
});
