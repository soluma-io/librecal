import type { Database } from "@/db/client";
import type { routingFormResponse } from "@/db/schema";
import type { BookingDetails } from "@/features/bookings/server/service";
import type { RoutingFormRow } from "@/features/routing-forms/server/service";
import type { EnqueueJob } from "@/jobs/booking-effects";
import type { Cipher } from "@/lib/crypto/encryption";
import type { SmsSender } from "@/lib/integrations/sms";
import type { FetchLike } from "@/lib/integrations/types";
import type { EmailRequest } from "@/lib/jobs/queues";
import type { WorkflowRow, WorkflowStepRow } from "../server/service";

/** What a workflow run is about: a booking, or a routing form submission. */
export type StepSubject =
  | { kind: "booking"; details: BookingDetails }
  | { kind: "form"; form: RoutingFormRow; response: typeof routingFormResponse.$inferSelect };

export type StepDeps = {
  db: Database;
  appUrl: string;
  /** Opens the booker's sealed manage token and a webhook step's secret. */
  cipher?: Cipher;
  enqueueEmail(email: EmailRequest, jobId: string): Promise<void>;
  /** Needed for chains: without it a one-step workflow runs as before and a longer chain logs `workflow.chain_disabled`. */
  enqueueJob?: EnqueueJob;
  /** Missing or null means SMS is off. */
  sms?: SmsSender | null;
  /** Missing means the SSRF-guarded fetch. */
  fetch?: FetchLike;
  now?: () => number;
  /** WEBHOOK_ALLOW_PRIVATE, for the default guarded fetch. */
  allowPrivate?: boolean;
};

export type StepOutcome = { next: "now" } | { next: "later"; at: number } | { next: "stop"; reason: string };

export type StepRunner = (step: WorkflowStepRow, subject: StepSubject, run: { jobId: string; workflow: WorkflowRow }, deps: StepDeps) => Promise<StepOutcome>;
