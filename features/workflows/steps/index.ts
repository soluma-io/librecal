import type { WorkflowStepConfig } from "@/db/schema/automation";
import type { WorkflowStepKind } from "../schemas";
import { runEmailStep } from "./email";
import { runFilterStep } from "./filter";
import { runSmsStep } from "./sms";
import type { StepRunner } from "./types";
import { runWebhookStep } from "./webhook";

/** Waits: the next step runs `minutes` from now (a delayed job, so nothing is held in memory). */
const runDelayStep: StepRunner = async (step, _subject, _run, deps) => {
  const { minutes } = step.config as Extract<WorkflowStepConfig, { minutes: number }>;
  return { next: "later", at: (deps.now ?? Date.now)() + minutes * 60_000 };
};

export const STEP_RUNNERS: Record<WorkflowStepKind, StepRunner> = {
  email: runEmailStep,
  sms: runSmsStep,
  webhook: runWebhookStep,
  delay: runDelayStep,
  filter: runFilterStep,
};
