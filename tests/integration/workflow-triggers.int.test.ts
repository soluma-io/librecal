import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { booking } from "@/db/schema";
import { scheduleEffects } from "@/jobs/booking-effects";
import { createBooking, findBookingById } from "@/features/bookings/server/service";
import { acceptBooking, rejectBooking } from "@/features/bookings/server/decisions";
import { createEventType, findPublicEventType, findPublicHost } from "@/features/event-types/server/service";
import { routingFormSchema } from "@/features/routing-forms/schemas";
import { createForm, submitResponse } from "@/features/routing-forms/server/service";
import { workflowInputSchema, type WorkflowInput } from "@/features/workflows/schemas";
import { saveWorkflowSteps, type WorkflowScope } from "@/features/workflows/server/service";
import { createFormNoBookingHandler } from "@/jobs/form-no-booking";
import { createWorkflowRunHandler } from "@/jobs/workflow-run";
import { stableJobId } from "@/lib/jobs/job-id";
import type { EmailRequest } from "@/lib/jobs/queues";
import { resetDatabase, testDatabase } from "./helpers";
import { booker, code, form, MON, NOW, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

type Queued = { key: string; payload: Record<string, unknown>; options: { id: string; startAfter?: Date } };
const queue = new Map<string, Queued>();
const enqueueJob = (async (key: string, payload: Record<string, unknown>, options: { id: string; startAfter?: Date }) => {
  if (!queue.has(options.id)) queue.set(options.id, { key, payload, options });
}) as never;

vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: "ada" }) }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "x".repeat(40), meetingServer: null }) }));
vi.mock("@/lib/jobs/enqueue", () => ({
  enqueue: async (key: string, payload: Record<string, unknown>, options: { id?: string; startAfter?: Date } = {}) => {
    const id = options.id ?? `${key}:${queue.size}`;
    if (key === "workflowRun" && !queue.has(id)) queue.set(id, { key, payload, options: { id, ...(options.startAfter && { startAfter: options.startAfter }) } });
    return "job";
  },
}));

const { noShowAction } = await import("@/features/bookings/server/decision-actions");
const { bookingActionJobs } = await import("@/features/api/server/booking-jobs");

const START = MON("10:00");
const eventScope = (id: string): WorkflowScope => ({ kind: "event_type", id });
const emailStep = (subject: string, extra: Record<string, unknown> = {}) => ({ kind: "email", recipient: "attendees", address: null, subject, body: "Hi", ...extra });
const flow = (trigger: string, steps: unknown[] = [emailStep(trigger)]): WorkflowInput =>
  workflowInputSchema.parse({ name: trigger, trigger, offsetMinutes: 0, enabled: true, steps });

const emails: EmailRequest[] = [];
const subjects = () => emails.map((e) => (e as { props: { subject: string } }).props.subject);
const handler = () =>
  createWorkflowRunHandler({ db, appUrl: "https://cal.test", now: () => NOW, enqueueEmail: async (email) => void emails.push(email), enqueueJob });
const runQueued = async () => {
  const h = handler();
  for (const job of [...queue.values()].filter((j) => j.key === "workflowRun")) await h([{ id: job.options.id, data: job.payload }]);
};

async function setup(patch: Record<string, unknown> = {}) {
  await managedWorld(db);
  queue.clear();
  emails.length = 0;
  const id = await createEventType(db, "ada", form(patch));
  const host = (await findPublicHost(db, "ada"))!;
  const eventType = (await findPublicEventType(db, host.id, "intro"))!;
  const created = await createBooking(db, { host, eventType, start: START, durationMin: 30, booker: booker(), guests: [], now: NOW });
  return { id, created };
}

describe("workflow triggers (NTF-011)", () => {
  beforeEach(() => resetDatabase(db));

  it("requested runs while pending; rejected runs after, and the queued requested step goes stale", async () => {
    const { id, created } = await setup({ requiresConfirmation: true });
    await saveWorkflowSteps(
      db,
      undefined,
      who("ada"),
      eventScope(id),
      null,
      flow("booking_requested", [emailStep("Requested"), { kind: "delay", minutes: 5 }, emailStep("Requested later")]),
    );
    await saveWorkflowSteps(
      db,
      undefined,
      who("ada"),
      eventScope(id),
      null,
      flow("booking_rejected", [emailStep("Rejected")]),
    );
    await saveWorkflowSteps(
      db,
      undefined,
      who("ada"),
      eventScope(id),
      null,
      flow("booking_created", [emailStep("Created")]),
    );
    expect(created.booking.status).toBe("pending");
    const effects = { db, enqueueJob, now: () => NOW };

    await scheduleEffects(effects, "requested", [created.booking]);
    await runQueued();
    expect(subjects()).toEqual(["Requested"]);
    const requestedLater = [...queue.values()].find((j) => j.payload.position === 1)!;

    const rejected = await rejectBooking(db, { bookingId: created.booking.id, hostId: "ada", now: NOW });
    await scheduleEffects(effects, "rejected", [rejected]);
    await runQueued();
    expect(subjects()).toEqual(["Requested", "Rejected"]);
    // The delayed requested step now finds a rejected booking and drops itself.
    await handler()([{ id: requestedLater.options.id, data: requestedLater.payload }]);
    expect(subjects()).toEqual(["Requested", "Rejected"]);
  });

  it("an accepted request starts booking_created, not booking_requested again", async () => {
    const { id, created } = await setup({ requiresConfirmation: true });
    await saveWorkflowSteps(db, undefined, who("ada"), eventScope(id), null, flow("booking_requested"));
    await saveWorkflowSteps(
      db,
      undefined,
      who("ada"),
      eventScope(id),
      null,
      flow("booking_created", [emailStep("Created")]),
    );
    const accepted = await acceptBooking(db, { bookingId: created.booking.id, hostId: "ada", now: NOW });
    await scheduleEffects({ db, enqueueJob, now: () => NOW }, "accepted", [accepted]);
    await runQueued();
    expect(subjects()).toEqual(["Created"]);
  });

  it("reassigned starts the booking_reassigned workflow", async () => {
    const { id, created } = await setup();
    await saveWorkflowSteps(
      db,
      undefined,
      who("ada"),
      eventScope(id),
      null,
      flow("booking_reassigned", [emailStep("Reassigned")]),
    );
    await scheduleEffects({ db, enqueueJob, now: () => NOW }, "reassigned", [created.booking]);
    await runQueued();
    expect(subjects()).toEqual(["Reassigned"]);
  });

  it("marking an attendee no-show starts the workflow once, through the action and through the API jobs", async () => {
    const { id, created } = await setup();
    await saveWorkflowSteps(
      db,
      undefined,
      who("ada"),
      eventScope(id),
      null,
      flow("no_show_updated", [emailStep("No-show")]),
    );
    const details = (await findBookingById(db, created.booking.id))!;
    const result = await noShowAction({ bookingId: created.booking.id, target: details.attendees[0].id, noShow: true });
    expect(result.status).toBe("success");
    expect([...queue.values()].filter((j) => j.key === "workflowRun")).toHaveLength(1);

    await bookingActionJobs.noShowChanged(created.booking.id);
    // Each mark is its own event: a second mark (different instant) starts one more run.
    expect([...queue.values()].filter((j) => j.key === "workflowRun")).toHaveLength(2);
    await runQueued();
    expect(subjects()).toEqual(["No-show", "No-show"]);
  });

  it("a no-show workflow of another event type is not started", async () => {
    const { created } = await setup();
    const other = await createEventType(db, "ada", form({ title: "Other", slug: "other" }));
    await saveWorkflowSteps(db, undefined, who("ada"), eventScope(other), null, flow("no_show_updated"));
    await bookingActionJobs.noShowChanged(created.booking.id);
    expect(queue.size).toBe(0);
  });
});

const routingForm = (fallbackMessage = "Thanks") =>
  routingFormSchema.parse({
    name: "Intake",
    fields: [{ key: "email", label: "Email", type: "email", required: true }],
    rules: [],
    fallback: { kind: "message", message: fallbackMessage },
  });
const submit = (formId: string, email = "lead@example.com") => submitResponse(db, formId, { email }, { enqueueWorkflow: enqueueJob, enqueueJob: (async () => {}) as never, enqueueDelivery: async () => {}, now: () => NOW });

describe("routing form workflow triggers (NTF-011)", () => {
  beforeEach(async () => {
    await managedWorld(db);
    queue.clear();
    emails.length = 0;
  });

  it("a submission starts the form's form_submitted workflow, which emails the answered address", async () => {
    const formId = await createForm(db, who("ada"), null, routingForm());
    await saveWorkflowSteps(
      db,
      undefined,
      who("ada"),
      { kind: "routing_form", id: formId },
      null,
      flow("form_submitted", [emailStep("Got it", { recipient: "attendees" })]),
    );
    await saveWorkflowSteps(
      db,
      undefined,
      who("ada"),
      { kind: "routing_form", id: formId },
      null,
      flow("form_submitted_no_booking", [emailStep("Never")]),
    );
    const { responseId } = await submit(formId);
    const jobs = [...queue.values()];
    expect(jobs).toHaveLength(1);
    expect(jobs[0].payload).toMatchObject({ position: 0, responseId });
    await runQueued();
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe("lead@example.com");
    expect(subjects()).toEqual(["Got it"]);
  });

  it("a team form also runs the team's form workflow; a disabled one does not", async () => {
    const teamId = (await db.query.team.findFirst())!.id;
    const formId = await createForm(db, who("bob"), teamId, routingForm());
    await saveWorkflowSteps(
      db,
      undefined,
      who("bob"),
      { kind: "team", id: teamId },
      null,
      flow("form_submitted", [emailStep("Team", { recipient: "attendees" })]),
    );
    await saveWorkflowSteps(db, undefined, who("bob"), { kind: "team", id: teamId }, null, {
      ...flow("form_submitted", [emailStep("Off")]),
      enabled: false,
    });
    await submit(formId);
    await runQueued();
    expect(subjects()).toEqual(["Team"]);
  });

  it("formNoBooking starts form_submitted_no_booking only when no booking carries the response", async () => {
    const formId = await createForm(db, who("ada"), null, routingForm());
    await saveWorkflowSteps(
      db,
      undefined,
      who("ada"),
      { kind: "routing_form", id: formId },
      null,
      flow("form_submitted_no_booking", [emailStep("No booking", { recipient: "attendees" })]),
    );
    const first = await submit(formId);
    const second = await submit(formId, "other@example.com");
    expect(queue.size).toBe(0);

    const eventTypeId = await createEventType(db, "ada", form());
    const host = (await findPublicHost(db, "ada"))!;
    const eventType = (await findPublicEventType(db, host.id, "intro"))!;
    const made = await createBooking(db, { host, eventType, start: START, durationMin: 30, booker: booker(), guests: [], now: NOW });
    await db.update(booking).set({ routingFormResponseId: second.responseId }).where(eq(booking.id, made.booking.id));
    expect(eventTypeId).toBeTruthy();

    const run = createFormNoBookingHandler({ db, enqueueDelivery: async () => {}, enqueueJob, now: () => NOW });
    await run([{ id: "j1", data: { responseId: second.responseId } }]);
    expect(queue.size).toBe(0);
    await run([{ id: "j2", data: { responseId: first.responseId } }]);
    expect([...queue.values()].map((j) => j.options.id)).toHaveLength(1);
    await runQueued();
    expect(subjects()).toEqual(["No booking"]);
    expect(queue.has(stableJobId(`workflow:${[...queue.values()][0].payload.workflowId}:${first.responseId}:form_submitted_no_booking`))).toBe(true);
  });

  it("a form trigger cannot be saved on an event type, and a member cannot add one to a team form", async () => {
    const { id } = await setup();
    await expect(
      saveWorkflowSteps(db, undefined, who("ada"), eventScope(id), null, flow("form_submitted")),
    ).rejects.toMatchObject({ code: "INVALID_SCOPE" });
    const teamId = (await db.query.team.findFirst())!.id;
    const formId = await createForm(db, who("bob"), teamId, routingForm());
    expect(
      await code(
        saveWorkflowSteps(db, undefined, who("cy"), { kind: "routing_form", id: formId }, null, flow("form_submitted")),
      ),
    ).toBe("NOT_FOUND");
    await expect(
      saveWorkflowSteps(db, undefined, who("bob"), { kind: "routing_form", id: formId }, null, flow("booking_created")),
    ).rejects.toMatchObject({ code: "INVALID_SCOPE" });
  });
});
