import { describe, expect, it } from "vitest";
import type { AttributeFilter } from "@/db/schema/attributes";
import type { AttributeCatalog, MemberAttributes } from "@/features/attributes/match";
import { routeHosts } from "./hosts";

const catalog: AttributeCatalog = new Map([
  ["region", { type: "multi_select", options: new Map([["emea", "EMEA"], ["apac", "APAC"], ["latam", "LATAM"]]) }],
  ["language", { type: "multi_select", options: new Map([["en", "English"], ["fr", "French"]]) }],
]);
const have = (...optionIds: string[]): MemberAttributes => new Map([["region", { optionIds, value: null, weights: new Map() }]]);
const withExtras = (m: MemberAttributes, extra: MemberAttributes): MemberAttributes => new Map([...m, ...extra]);
const members = new Map<string, MemberAttributes>([
  ["bob", withExtras(have("emea"), new Map([["language", { optionIds: ["en"], value: null, weights: new Map() }]]))],
  ["cy", have("apac")],
  ["dee", withExtras(have("emea", "apac"), new Map([["region", { optionIds: ["emea", "apac"], value: null, weights: new Map([["emea", 300], ["apac", 50]]) }]]))],
]);
const hosts = [{ userId: "bob" }, { userId: "cy" }, { userId: "dee" }];
const byField: AttributeFilter = { match: "all", conditions: [{ attributeId: "region", operator: "in", value: { kind: "field", fieldKey: "region" } }] };
const fixed: AttributeFilter = { match: "all", conditions: [{ attributeId: "region", operator: "in", value: { kind: "options", optionIds: ["emea"] } }] };
const route = (filter: AttributeFilter, answers: Record<string, string>) =>
  routeHosts({ formId: "f1", ruleId: "r1", filter: { filter, fallback: null, weightAttributeId: null }, hosts, members, catalog, answers });

describe("routeHosts", () => {
  it("keeps the members whose attribute matches the answer", () => {
    expect(route(byField, { region: "APAC" })).toEqual({ hosts: [{ userId: "cy", weight: null }, { userId: "dee", weight: null }], usedFallback: false, queueKey: null });
  });
  it("gives an empty list when nobody matches", () => {
    expect(route(byField, { region: "LATAM" }).hosts).toEqual([]);
  });
  it("ignores the answer for a fixed-option filter", () => {
    expect(route(fixed, { region: "APAC" }).hosts.map((h) => h.userId)).toEqual(["bob", "dee"]);
  });
  it("treats a host without attributes as not matching", () => {
    const out = routeHosts({ formId: "f1", ruleId: "r1", filter: { filter: byField, fallback: null, weightAttributeId: null }, hosts: [{ userId: "zed" }], members, catalog, answers: { region: "APAC" } });
    expect(out.hosts).toEqual([]);
  });
  const english: AttributeFilter = { match: "all", conditions: [{ attributeId: "language", operator: "in", value: { kind: "options", optionIds: ["en"] } }] };
  it("applies the fallback filter when the filter leaves nobody, and says so", () => {
    const out = routeHosts({ formId: "f1", ruleId: "r1", filter: { filter: byField, fallback: english, weightAttributeId: null }, hosts, members, catalog, answers: { region: "LATAM" } });
    expect(out.hosts.map((h) => h.userId)).toEqual(["bob"]);
    expect(out.usedFallback).toBe(true);
  });
  it("does not use the fallback when the filter matches", () => {
    const out = routeHosts({ formId: "f1", ruleId: "r1", filter: { filter: byField, fallback: english, weightAttributeId: null }, hosts, members, catalog, answers: { region: "EMEA" } });
    expect(out.usedFallback).toBe(false);
  });
  it("keeps an empty result empty without a fallback", () => {
    expect(route(byField, { region: "LATAM" })).toMatchObject({ hosts: [], usedFallback: false });
  });
  it("weighs hosts by the attribute option the answer resolved to", () => {
    const out = routeHosts({ formId: "f1", ruleId: "r1", filter: { filter: byField, fallback: null, weightAttributeId: "region" }, hosts, members, catalog, answers: { region: "EMEA" } });
    expect(out.hosts).toEqual([{ userId: "bob", weight: null }, { userId: "dee", weight: 300 }]);
    expect(out.queueKey).toBe("f1:r1:emea");
  });
  it("uses the form and rule in the queue key only when the answer names several options", () => {
    const out = routeHosts({ formId: "f1", ruleId: "r1", filter: { filter: byField, fallback: null, weightAttributeId: "region" }, hosts, members, catalog, answers: { region: ["EMEA", "APAC"] } });
    expect(out.queueKey).toBe("f1:r1");
    expect(out.hosts.find((h) => h.userId === "dee")?.weight).toBe(300);
  });
  it("weighs by every option when no condition names the weight attribute", () => {
    const out = routeHosts({ formId: "f1", ruleId: "r1", filter: { filter: english, fallback: null, weightAttributeId: "region" }, hosts, members, catalog, answers: {} });
    expect(out.hosts).toEqual([{ userId: "bob", weight: null }]);
    expect(out.queueKey).toBe("f1:r1");
  });
});
