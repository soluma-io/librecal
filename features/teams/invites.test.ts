import { describe, expect, it } from "vitest";
import { MAX_CSV_ROWS, parseInviteCsv } from "./invites";

describe("parseInviteCsv", () => {
  it("reads rows, defaults the role and names the line of a bad email", () => {
    const out = parseInviteCsv("email,role\nA@x.com,admin\nnot-an-email,member\nb@x.com\n");
    expect(out.rows).toEqual([
      { line: 2, email: "a@x.com", role: "admin" },
      { line: 4, email: "b@x.com", role: "member" },
    ]);
    expect(out.errors).toEqual([{ line: 3, message: expect.stringContaining("email") }]);
  });

  it("accepts semicolons, quoted fields and a BOM", () => {
    const out = parseInviteCsv('﻿"email";"role"\r\n"a@x.com";"owner"\r\n');
    expect(out.rows).toEqual([{ line: 2, email: "a@x.com", role: "owner" }]);
    expect(out.errors).toEqual([]);
  });

  it("reports an unknown role", () => {
    const out = parseInviteCsv("email,role\na@x.com,boss\n");
    expect(out.rows).toEqual([]);
    expect(out.errors).toEqual([{ line: 2, message: expect.stringContaining("role") }]);
  });

  it("keeps the first of a duplicate email", () => {
    const out = parseInviteCsv("email,role\na@x.com,admin\nA@x.com,member\n");
    expect(out.rows).toEqual([{ line: 2, email: "a@x.com", role: "admin" }]);
    expect(out.errors).toEqual([]);
  });

  it("refuses more than 100 rows with one error", () => {
    const body = Array.from({ length: MAX_CSV_ROWS + 1 }, (_, i) => `u${i}@x.com`).join("\n");
    const out = parseInviteCsv(`email\n${body}`);
    expect(out.rows).toEqual([]);
    expect(out.errors).toEqual([{ line: 0, message: expect.stringContaining("at most 100 rows") }]);
  });

  it("refuses a file over 64 KB", () => {
    const out = parseInviteCsv(`email\n${"a".repeat(70_000)}`);
    expect(out.rows).toEqual([]);
    expect(out.errors).toHaveLength(1);
  });

  it("needs an email column", () => {
    const out = parseInviteCsv("name,role\nAnn,member\n");
    expect(out.rows).toEqual([]);
    expect(out.errors).toEqual([{ line: 1, message: expect.stringContaining("email") }]);
  });

  it("skips blank lines", () => {
    const out = parseInviteCsv("email\n\na@x.com\n\n");
    expect(out.rows).toEqual([{ line: 3, email: "a@x.com", role: "member" }]);
  });
});
