import { describe, expect, it } from "vitest";
import type { AttributeFilter } from "@/db/schema/attributes";
import type { AttributeCatalog, MemberAttributes } from "@/features/attributes/match";
import { routeHosts } from "./hosts";

const catalog: AttributeCatalog = new Map([["region", { type: "multi_select", options: new Map([["emea", "EMEA"], ["apac", "APAC"], ["latam", "LATAM"]]) }]]);
const have = (...optionIds: string[]): MemberAttributes => new Map([["region", { optionIds, value: null, weights: new Map() }]]);
const members = new Map<string, MemberAttributes>([
  ["bob", have("emea")],
  ["cy", have("apac")],
  ["dee", have("emea", "apac")],
]);
const hosts = [{ userId: "bob" }, { userId: "cy" }, { userId: "dee" }];
const byField: AttributeFilter = { match: "all", conditions: [{ attributeId: "region", operator: "in", value: { kind: "field", fieldKey: "region" } }] };
const fixed: AttributeFilter = { match: "all", conditions: [{ attributeId: "region", operator: "in", value: { kind: "options", optionIds: ["emea"] } }] };
const route = (filter: AttributeFilter, answers: Record<string, string>) =>
  routeHosts({ filter: { filter, fallback: null, weightAttributeId: null }, hosts, members, catalog, answers });

describe("routeHosts", () => {
  it("keeps the members whose attribute matches the answer", () => {
    expect(route(byField, { region: "APAC" })).toEqual({ hosts: [{ userId: "cy", weight: null }, { userId: "dee", weight: null }], usedFallback: false });
  });
  it("gives an empty list when nobody matches", () => {
    expect(route(byField, { region: "LATAM" }).hosts).toEqual([]);
  });
  it("ignores the answer for a fixed-option filter", () => {
    expect(route(fixed, { region: "APAC" }).hosts.map((h) => h.userId)).toEqual(["bob", "dee"]);
  });
  it("treats a host without attributes as not matching", () => {
    const out = routeHosts({ filter: { filter: byField, fallback: null, weightAttributeId: null }, hosts: [{ userId: "zed" }], members, catalog, answers: { region: "APAC" } });
    expect(out.hosts).toEqual([]);
  });
});
