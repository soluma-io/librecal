import { describe, expect, it } from "vitest";
import { attributesToCsv, parseAttributesCsv } from "./csv";
import type { AttributeView } from "./server/service";

const attr = (id: string, slug: string, type: AttributeView["type"], options: string[] = []): AttributeView => ({
  id,
  organizationId: "default",
  teamId: "t",
  name: slug,
  slug,
  type,
  position: 0,
  createdAt: new Date(0),
  options: options.map((v) => ({ id: `${id}-${v.toLowerCase()}`, value: v })),
});
const region = attr("region", "region", "multi_select", ["EMEA", "APAC"]);
const bio = attr("bio", "bio", "text");
const score = attr("score", "score", "number");
const attrs = [region, bio, score];

describe("attributes CSV", () => {
  it("round-trips select values with weights", () => {
    const values = [
      { attributeId: "region", optionId: "region-emea", value: null, weight: 200 },
      { attributeId: "region", optionId: "region-apac", value: null, weight: null },
      { attributeId: "score", optionId: null, value: "7", weight: null },
    ];
    const csv = attributesToCsv(attrs, [{ email: "dee@example.com", values }]);
    expect(csv).toContain("EMEA*200|APAC");
    const parsed = parseAttributesCsv(csv, attrs);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].email).toBe("dee@example.com");
    expect(parsed.rows[0].values).toHaveLength(3);
    expect(parsed.rows[0].values).toEqual(expect.arrayContaining(values));
    expect(parsed.rows[0].cleared).toEqual(["bio"]);
  });

  it("neutralizes formula cells on export", () => {
    const csv = attributesToCsv(attrs, [{ email: "a@example.com", values: [{ attributeId: "bio", optionId: null, value: "=cmd()", weight: null }] }]);
    expect(csv).toContain("'=cmd()");
  });

  it("reports an unknown column once for the file", () => {
    const parsed = parseAttributesCsv("email,region,nope,other\na@example.com,EMEA,x,y\n", attrs);
    expect(parsed.rows).toEqual([]);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0].message).toContain("nope");
  });

  it("reports an unknown option on its line, accepts semicolons and a BOM", () => {
    const parsed = parseAttributesCsv("﻿email;region\na@example.com;EMEA\nb@example.com;LATAM\n", attrs);
    expect(parsed.rows.map((r) => r.line)).toEqual([2]);
    expect(parsed.errors).toEqual([{ line: 3, message: expect.stringContaining("LATAM") }]);
  });

  it("reports bad weights and bad numbers", () => {
    const parsed = parseAttributesCsv("email,region,score\na@example.com,EMEA*0,1\nb@example.com,EMEA,abc\n", attrs);
    expect(parsed.errors.map((e) => e.line)).toEqual([2, 3]);
  });

  it("clears an empty cell and leaves an absent column alone", () => {
    const parsed = parseAttributesCsv("email,region\na@example.com,\n", attrs);
    expect(parsed.rows[0].values).toEqual([]);
    expect(parsed.rows[0].cleared).toEqual(["region"]);
  });

  it("refuses more than 500 rows with one error", () => {
    const text = `email,bio\n${Array.from({ length: 501 }, (_, i) => `u${i}@example.com,x`).join("\n")}\n`;
    const parsed = parseAttributesCsv(text, attrs);
    expect(parsed.rows).toEqual([]);
    expect(parsed.errors).toHaveLength(1);
  });

  it("handles quoted cells", () => {
    const parsed = parseAttributesCsv('email,bio\na@example.com,"hello, ""world"""\n', attrs);
    expect(parsed.rows[0].values[0].value).toBe('hello, "world"');
  });
});
