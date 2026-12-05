import { describe, expect, it } from "vitest";
import { attributeFilterSchema, attributeInputSchema, memberValuesSchema } from "./schemas";

const base = { name: "Region", slug: "region", type: "multi_select" as const, options: [{ value: "EMEA" }, { value: "APAC" }] };

describe("attributeInputSchema", () => {
  it("accepts a select attribute with options", () => {
    expect(attributeInputSchema.safeParse(base).success).toBe(true);
  });
  it("refuses a single_select without options", () => {
    expect(attributeInputSchema.safeParse({ ...base, type: "single_select", options: [] }).success).toBe(false);
  });
  it("refuses a text attribute with options", () => {
    expect(attributeInputSchema.safeParse({ ...base, type: "text" }).success).toBe(false);
  });
  it("accepts a text attribute without options", () => {
    expect(attributeInputSchema.safeParse({ ...base, type: "text", options: undefined }).success).toBe(true);
  });
  it("refuses options that differ only in case", () => {
    expect(attributeInputSchema.safeParse({ ...base, options: [{ value: "A" }, { value: "a" }] }).success).toBe(false);
  });
  it("refuses an option containing a CSV reserved character", () => {
    expect(attributeInputSchema.safeParse({ ...base, options: [{ value: "x|y" }] }).success).toBe(false);
    expect(attributeInputSchema.safeParse({ ...base, options: [{ value: "x*2" }] }).success).toBe(false);
  });
  it("refuses a bad slug", () => {
    expect(attributeInputSchema.safeParse({ ...base, slug: "Region" }).success).toBe(false);
  });
});

describe("memberValuesSchema", () => {
  it("defaults the weight to null and bounds it", () => {
    expect(memberValuesSchema.parse([{ attributeId: "a", optionId: "o", value: null }])[0].weight).toBeNull();
    expect(memberValuesSchema.safeParse([{ attributeId: "a", optionId: "o", value: null, weight: 1001 }]).success).toBe(false);
  });
});

describe("attributeFilterSchema", () => {
  const cond = { attributeId: "a", operator: "in", value: { kind: "options", optionIds: ["o"] } };
  it("accepts one to ten conditions", () => {
    expect(attributeFilterSchema.safeParse({ match: "all", conditions: [cond] }).success).toBe(true);
    expect(attributeFilterSchema.safeParse({ match: "all", conditions: [] }).success).toBe(false);
    expect(attributeFilterSchema.safeParse({ match: "any", conditions: Array(11).fill(cond) }).success).toBe(false);
  });
  it("bounds sources", () => {
    const f = (value: unknown) => attributeFilterSchema.safeParse({ match: "all", conditions: [{ ...cond, value }] }).success;
    expect(f({ kind: "options", optionIds: [] })).toBe(false);
    expect(f({ kind: "text", value: "x".repeat(201) })).toBe(false);
    expect(f({ kind: "field", fieldKey: "Region" })).toBe(false);
    expect(f({ kind: "field", fieldKey: "region" })).toBe(true);
  });
});
