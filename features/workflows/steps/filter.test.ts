import { describe, expect, it } from "vitest";
import type { WorkflowRow, WorkflowStepRow } from "../server/service";
import { runFilterStep } from "./filter";
import type { StepDeps, StepSubject } from "./types";

const form = (answers: Record<string, string | string[] | number>): StepSubject =>
  ({ kind: "form", form: { id: "f", name: "F", fields: [] }, response: { id: "r", answers, createdAt: new Date() } }) as unknown as StepSubject;

const step = (config: unknown): WorkflowStepRow => ({ id: "s1", workflowId: "w", position: 1, kind: "filter", config }) as WorkflowStepRow;
const run = { jobId: "j", workflow: { id: "w" } as WorkflowRow };
const deps = {} as StepDeps;
const inPlan = step({ match: "all", conditions: [{ field: "plan", operator: "in", value: ["pro", "team"] }] });

describe("filter step (NTF-011)", () => {
  it("continues when an `in` condition matches an answer", async () => {
    expect(await runFilterStep(inPlan, form({ plan: "Pro" }), run, deps)).toEqual({ next: "now" });
    expect(await runFilterStep(inPlan, form({ plan: ["free", "team"] }), run, deps)).toEqual({ next: "now" });
  });

  it("stops the chain when the answer does not match", async () => {
    expect(await runFilterStep(inPlan, form({ plan: "free" }), run, deps)).toMatchObject({ next: "stop" });
  });

  it("stops when the answer is missing and the condition is `equals`", async () => {
    const equals = step({ match: "all", conditions: [{ field: "plan", operator: "equals", value: ["pro"] }] });
    expect(await runFilterStep(equals, form({}), run, deps)).toMatchObject({ next: "stop", reason: "filter_not_matched" });
  });
});
