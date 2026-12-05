import type { WorkflowStepConfig } from "@/db/schema/automation";
import { ruleMatches } from "@/features/routing-forms/evaluate";
import { facts } from "./context";
import type { StepRunner } from "./types";

type FilterConfig = Extract<WorkflowStepConfig, { conditions: unknown }>;

/** A filter only stops the chain: no branching. A miss ends the run here. */
export const runFilterStep: StepRunner = async (step, subject) => {
  const config = step.config as FilterConfig;
  return ruleMatches(config, facts(subject)) ? { next: "now" } : { next: "stop", reason: "filter_not_matched" };
};
