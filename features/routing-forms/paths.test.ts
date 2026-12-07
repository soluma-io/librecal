import { describe, expect, it } from "vitest";
import { formHref, formsListHref, newFormHref } from "./paths";

describe("routing form addresses", () => {
  it("keeps a person's own form under Routing forms", () => {
    expect(formHref({ id: "f1", teamId: null })).toBe("/routing-forms/f1");
    expect(formHref({ id: "f1", teamId: null }, "responses")).toBe("/routing-forms/f1?tab=responses");
    expect(newFormHref(null)).toBe("/routing-forms/new");
    expect(formsListHref(null)).toBe("/routing-forms");
  });

  it("keeps a team's form under its team", () => {
    expect(formHref({ id: "f2", teamId: "t1" })).toBe("/teams/t1/routing-forms/f2");
    expect(formHref({ id: "f2", teamId: "t1" }, "share")).toBe("/teams/t1/routing-forms/f2?tab=share");
    expect(newFormHref("t1")).toBe("/teams/t1/routing-forms/new");
    expect(formsListHref("t1")).toBe("/teams/t1?tab=routing-forms");
  });
});
