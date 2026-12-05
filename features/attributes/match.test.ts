import { describe, expect, it } from "vitest";
import { type AttributeCatalog, conditionHolds, filterMatches, type MemberAttributes, weightFor } from "./match";

const catalog: AttributeCatalog = new Map([
  ["region", { type: "multi_select", options: new Map([["emea", "EMEA"], ["apac", "APAC"]]) }],
  ["score", { type: "number", options: new Map() }],
  ["bio", { type: "text", options: new Map() }],
]);
const member = (entries: [string, { optionIds?: string[]; value?: string | null; weights?: [string, number | null][] }][]): MemberAttributes =>
  new Map(entries.map(([k, v]) => [k, { optionIds: v.optionIds ?? [], value: v.value ?? null, weights: new Map(v.weights ?? []) }]));
const field = (operator: "in" | "not_in" | "equals" | "not_equals") => ({ attributeId: "region", operator, value: { kind: "field" as const, fieldKey: "region" } });

describe("conditionHolds", () => {
  const apac = member([["region", { optionIds: ["apac"] }]]);
  it("resolves a field answer case-insensitively", () => {
    expect(conditionHolds(field("in"), member([["region", { optionIds: ["emea"] }]]), catalog, { region: " emea " })).toBe(true);
  });
  it("matches any option of a multi-select answer", () => {
    expect(conditionHolds(field("in"), apac, catalog, { region: ["EMEA", "APAC"] })).toBe(true);
    expect(conditionHolds(field("not_in"), apac, catalog, { region: ["EMEA", "APAC"] })).toBe(false);
  });
  it("makes in false and not_in true for an unanswered field or unknown option", () => {
    expect(conditionHolds(field("in"), apac, catalog, {})).toBe(false);
    expect(conditionHolds(field("not_in"), apac, catalog, {})).toBe(true);
    expect(conditionHolds(field("in"), apac, catalog, { region: "LATAM" })).toBe(false);
  });
  it("fails in and passes not_in for a member without the attribute", () => {
    const none: MemberAttributes = new Map();
    expect(conditionHolds(field("in"), none, catalog, { region: "EMEA" })).toBe(false);
    expect(conditionHolds(field("not_in"), none, catalog, { region: "EMEA" })).toBe(true);
    expect(conditionHolds(field("equals"), none, catalog, { region: "EMEA" })).toBe(false);
  });
  it("uses fixed option sources", () => {
    const c = { attributeId: "region", operator: "in" as const, value: { kind: "options" as const, optionIds: ["apac"] } };
    expect(conditionHolds(c, apac, catalog, {})).toBe(true);
  });
  it("compares numbers", () => {
    const gt = { attributeId: "score", operator: "gt" as const, value: { kind: "text" as const, value: "3" } };
    expect(conditionHolds(gt, member([["score", { value: "5" }]]), catalog, {})).toBe(true);
    expect(conditionHolds(gt, member([["score", { value: "five" }]]), catalog, {})).toBe(false);
    expect(conditionHolds(gt, new Map(), catalog, {})).toBe(false);
  });
  it("compares text case-insensitively", () => {
    const m = member([["bio", { value: "Loves Rust" }]]);
    const c = (operator: "equals" | "not_equals" | "contains", value: string) => ({ attributeId: "bio", operator, value: { kind: "text" as const, value } });
    expect(conditionHolds(c("contains", "rust"), m, catalog, {})).toBe(true);
    expect(conditionHolds(c("equals", "loves rust"), m, catalog, {})).toBe(true);
    expect(conditionHolds(c("not_equals", "x"), m, catalog, {})).toBe(true);
    expect(conditionHolds(c("not_equals", "x"), new Map(), catalog, {})).toBe(true);
  });
});

describe("filterMatches", () => {
  const apac = member([["region", { optionIds: ["apac"] }]]);
  const yes = { attributeId: "region", operator: "in" as const, value: { kind: "options" as const, optionIds: ["apac"] } };
  const no = { attributeId: "region", operator: "in" as const, value: { kind: "options" as const, optionIds: ["emea"] } };
  it("applies all and any", () => {
    expect(filterMatches({ match: "all", conditions: [yes, no] }, apac, catalog, {})).toBe(false);
    expect(filterMatches({ match: "any", conditions: [yes, no] }, apac, catalog, {})).toBe(true);
  });
  it("never matches an empty list", () => {
    expect(filterMatches({ match: "all", conditions: [] }, apac, catalog, {})).toBe(false);
    expect(filterMatches({ match: "any", conditions: [] }, apac, catalog, {})).toBe(false);
  });
});

describe("weightFor", () => {
  const m = member([["region", { optionIds: ["emea", "apac"], weights: [["emea", 200], ["apac", 500]] }]]);
  it("returns the highest weight among matching options", () => {
    expect(weightFor(m, "region", new Set(["emea", "apac"]))).toBe(500);
    expect(weightFor(m, "region", new Set(["emea"]))).toBe(200);
  });
  it("returns null when none is set", () => {
    expect(weightFor(m, "region", new Set(["latam"]))).toBeNull();
    expect(weightFor(member([["region", { optionIds: ["emea"], weights: [["emea", null]] }]]), "region", new Set(["emea"]))).toBeNull();
    expect(weightFor(m, "other", new Set(["emea"]))).toBeNull();
  });
});
