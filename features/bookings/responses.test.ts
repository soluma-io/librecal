import { describe, expect, it } from "vitest";
import type { Question } from "@/features/event-types/schemas";
import { answersSchema, prefillAnswers, utmFrom, visibleQuestions } from "./responses";

const q = (key: string, type: Question["type"], extra: Partial<Question> = {}): Question => ({
  key,
  type,
  label: key,
  placeholder: null,
  required: false,
  hidden: false,
  options: [],
  condition: null,
  ...extra,
});

const questions: Question[] = [
  q("company", "short_text", { required: true }),
  q("size", "select", { options: ["1-10", "11-50"] }),
  q("topics", "checkbox", { options: ["A", "B"] }),
  q("phone", "phone"),
  q("agree", "boolean", { required: true }),
  q("seats", "number"),
  q("campaign", "short_text", { hidden: true }),
];

describe("answersSchema (EVT-009)", () => {
  it("accepts valid answers, normalizes them and drops unknown keys", () => {
    const parsed = answersSchema(questions).parse({ company: " ACME ", size: "1-10", topics: ["A", "A"], phone: "+90 555 123 4567", agree: true, seats: "3", evil: "x" });
    expect(parsed).toEqual({ company: "ACME", size: "1-10", topics: ["A"], phone: "+905551234567", agree: true, seats: 3 });
  });

  it("rejects missing required answers and values outside the options", () => {
    const result = answersSchema(questions).safeParse({ company: "", size: "1000+", topics: ["C"], agree: false });
    expect(result.success).toBe(false);
    const paths = result.error!.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["company", "size", "topics", "agree"]));
  });

  it("a required number isn't satisfied by an empty value", () => {
    const schema = answersSchema([q("seats", "number", { required: true })]);
    for (const empty of ["", "  ", null, []]) expect(schema.safeParse({ seats: empty }).success).toBe(false);
    expect(schema.parse({ seats: "2.5" })).toEqual({ seats: 2.5 });
  });

  it("optional answers may be empty; hidden questions are never required", () => {
    expect(answersSchema(questions).parse({ company: "X", agree: true, size: "", topics: [], phone: "" })).toEqual({ company: "X", agree: true });
  });
});

describe("URL prefill (BKG-014)", () => {
  it("reads known question keys, validates choices and collects utm_* parameters", () => {
    expect(prefillAnswers(questions, { company: "ACME", size: "nope", topics: "A,C", agree: "yes", campaign: "fall", other: "x" })).toEqual({
      company: "ACME",
      topics: ["A"],
      agree: true,
      campaign: "fall",
    });
    expect(utmFrom({ utm_source: "newsletter", utm_medium: "email", name: "x", utm_BAD: "y" })).toEqual({ utm_source: "newsletter", utm_medium: "email" });
    expect(utmFrom({})).toBeNull();
  });
});

describe("conditional questions (EVT-021)", () => {
  const cond = (questionKey: string, value: string[], operator: "equals" | "in" = "in") => ({ questionKey, operator, value });
  const qs: Question[] = [
    q("size", "select", { options: ["1-10", "50+"] }),
    q("budget", "short_text", { required: true, condition: cond("size", ["50+"]) }),
  ];

  it("shows a conditional question only when the parent answer matches", () => {
    expect(visibleQuestions(qs, { size: "50+" }).map((x) => x.key)).toEqual(["size", "budget"]);
    expect(visibleQuestions(qs, { size: "1-10" }).map((x) => x.key)).toEqual(["size"]);
    expect(visibleQuestions(qs, {}).map((x) => x.key)).toEqual(["size"]);
  });

  it("drops a hidden question's answer and does not enforce its required flag", () => {
    expect(answersSchema(qs).parse({ size: "1-10", budget: "10k" })).toEqual({ size: "1-10" });
    expect(answersSchema(qs).parse({ size: "1-10" })).toEqual({ size: "1-10" });
  });

  it("enforces a required conditional question once it is visible", () => {
    expect(answersSchema(qs).safeParse({ size: "50+" }).success).toBe(false);
    expect(answersSchema(qs).parse({ size: "50+", budget: "10k" })).toEqual({ size: "50+", budget: "10k" });
  });

  it("matches a boolean parent against true and false", () => {
    const b = [q("vip", "boolean"), q("perk", "short_text", { condition: cond("vip", ["true"], "equals") })];
    expect(visibleQuestions(b, { vip: true }).map((x) => x.key)).toEqual(["vip", "perk"]);
    expect(visibleQuestions(b, { vip: false }).map((x) => x.key)).toEqual(["vip"]);
  });
});

describe("address and multi-email answers (EVT-009)", () => {
  it("multi_email lowercases and removes duplicates", () => {
    const schema = answersSchema([q("cc", "multi_email")]);
    expect(schema.parse({ cc: ["A@x.io", "a@x.io"] })).toEqual({ cc: ["a@x.io"] });
  });

  it("multi_email takes at most ten addresses", () => {
    const schema = answersSchema([q("cc", "multi_email")]);
    const eleven = Array.from({ length: 11 }, (_, i) => `p${i}@x.io`);
    expect(schema.safeParse({ cc: eleven }).success).toBe(false);
  });

  it("a required address is not satisfied by an empty value", () => {
    const schema = answersSchema([q("where", "address", { required: true })]);
    for (const empty of ["", "  ", null]) expect(schema.safeParse({ where: empty }).success).toBe(false);
    expect(schema.parse({ where: "1 Main St" })).toEqual({ where: "1 Main St" });
  });

  it("prefill splits a multi_email parameter on commas", () => {
    expect(prefillAnswers([q("cc", "multi_email")], { cc: "a@x.io, b@x.io,," })).toEqual({ cc: ["a@x.io", "b@x.io"] });
  });
});
