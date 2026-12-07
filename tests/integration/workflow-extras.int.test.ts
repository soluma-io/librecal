import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { workflow, workflowStep } from "@/db/schema";
import { createBooking } from "@/features/bookings/server/service";
import { createEventType, findPublicEventType, findPublicHost } from "@/features/event-types/server/service";
import { workflowInputSchema, type WorkflowInput } from "@/features/workflows/schemas";
import { createWorkflow, createTeamWorkflow, duplicateWorkflow, listWorkflows } from "@/features/workflows/server/service";
import { createWorkflowRunHandler } from "@/jobs/workflow-run";
import { createCipher } from "@/lib/crypto/encryption";
import { emailJobPayload, openEmail, sealEmail, type EmailRequest } from "@/lib/jobs/queues";
import { resetDatabase, testDatabase } from "./helpers";
import { booker, code, form, MON, NOW, adminWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them ("ada" is a server admin). */
const who = (id: string): TeamActor => ({ id, role: id === "ada" ? "admin" : "user" });

const { db, close } = testDatabase();
afterAll(close);

const cipher = createCipher({ current: Buffer.alloc(32, 7).toString("base64") });
const START = MON("10:00");
const appUrl = "https://cal.example.com";

const QUESTIONS = [{ key: "company", type: "short_text", label: "Company", placeholder: null, required: false, hidden: false, options: [] }];

async function setup() {
  await adminWorld(db);
  const id = await createEventType(db, "ada", form({ questions: QUESTIONS }));
  const host = (await findPublicHost(db, "ada"))!;
  const eventType = (await findPublicEventType(db, host.id, "intro"))!;
  const created = await createBooking(db, { host, eventType, start: START, durationMin: 30, booker: { ...booker(), name: "Ada Lovelace" }, guests: [], responses: { company: "ACME" }, now: NOW });
  return { id, created };
}

const email = (extra: Record<string, unknown> = {}) => ({ kind: "email" as const, recipient: "attendees" as const, address: null, subject: "Hi", body: "Hello", ...extra });
const input = (steps: unknown[]): WorkflowInput => workflowInputSchema.parse({ name: "Extras", trigger: "booking_created", offsetMinutes: 0, enabled: true, steps });

async function runFirstStep(workflowId: string, bookingId: string) {
  const emails: EmailRequest[] = [];
  const handler = createWorkflowRunHandler({ db, appUrl, cipher, now: () => NOW, sms: null, enqueueEmail: async (e) => void emails.push(e) });
  await handler([{ id: "job-1", data: { workflowId, position: 0, bookingId, expectedStart: START } }]);
  return emails;
}

describe("workflow email extras (NTF-012)", () => {
  beforeEach(() => resetDatabase(db));

  it("an attachIcs step with a sender name enqueues mail whose sealed payload carries both", async () => {
    const { id, created } = await setup();
    const wf = await createWorkflow(
      db,
      who("ada"),
      id,
      input([email({ senderName: "Acme Support", attachIcs: true })]),
      cipher,
    );
    const [request] = await runFirstStep(wf, created.booking.id);
    expect(request).toMatchObject({ to: "b1@example.com", fromName: "Acme Support", template: "workflow" });
    const sealed = sealEmail(cipher, request);
    expect(sealed.fromName).toBe("Acme Support");
    const opened = openEmail(cipher, emailJobPayload.parse(sealed));
    expect(opened.template === "workflow" && opened.props.ics?.method).toBe("REQUEST");
    expect(opened.template === "workflow" && opened.props.ics?.content).toContain("BEGIN:VEVENT");
  });

  it("sends no .ics and no sender name unless the step asks for them", async () => {
    const { id, created } = await setup();
    const wf = await createWorkflow(db, who("ada"), id, input([email()]), cipher);
    const [request] = await runFirstStep(wf, created.booking.id);
    expect("fromName" in request).toBe(false);
    expect(request.template === "workflow" && "ics" in request.props).toBe(false);
  });

  it("rejects a sender name with quotes, angle brackets or line breaks", () => {
    for (const senderName of ['A"B', "A<b>", "A\r\nBcc: x", "x".repeat(61)]) expect(workflowInputSchema.safeParse({ name: "W", trigger: "booking_created", offsetMinutes: 0, enabled: true, steps: [email({ senderName })] }).success).toBe(false);
  });

  it("renders the first name and a booking answer in the subject", async () => {
    const { id, created } = await setup();
    const wf = await createWorkflow(
      db,
      who("ada"),
      id,
      input([email({ subject: "{attendee_first_name}, {answer:company} / {answer:nope} ({event_slug})" })]),
      cipher,
    );
    const [request] = await runFirstStep(wf, created.booking.id);
    expect(request.template === "workflow" && request.props.subject).toBe("Ada, ACME / — (intro)");
  });

  it("duplicates every step into the same scope, disabled, with a new webhook secret", async () => {
    const { id } = await setup();
    const wf = await createWorkflow(
      db,
      who("ada"),
      id,
      input([
        email({ senderName: "Acme" }),
        { kind: "delay", minutes: 5 },
        { kind: "webhook", url: "https://hooks.example.com/x" },
      ]),
      cipher,
    );
    const [original] = await listWorkflows(db, "ada", id);
    const copy = await duplicateWorkflow(db, who("ada"), wf, cipher);
    expect(copy.secrets).toHaveLength(1);
    expect(copy.secrets[0].position).toBe(2);
    const [row] = await db.select().from(workflow).where(eq(workflow.id, copy.id));
    expect(row).toMatchObject({ name: "Copy of Extras", enabled: false, eventTypeId: id, trigger: "booking_created" });
    const copied = await db.select().from(workflowStep).where(eq(workflowStep.workflowId, copy.id)).orderBy(asc(workflowStep.position));
    expect(copied.map((s) => s.kind)).toEqual(["email", "delay", "webhook"]);
    expect(copied[0].config).toMatchObject({ senderName: "Acme" });
    expect(copied.every((s) => original.steps.every((o) => o.id !== s.id))).toBe(true);
    const sealedOf = async (workflowId: string) => (await db.select().from(workflowStep).where(eq(workflowStep.workflowId, workflowId)).orderBy(asc(workflowStep.position)))[2].config;
    expect(await sealedOf(copy.id)).not.toEqual(await sealedOf(wf));
    expect(await listWorkflows(db, "ada", id)).toHaveLength(2);
  });

  it("only a manager can duplicate: another user and a plain team member get NOT_FOUND", async () => {
    const { id } = await setup();
    const wf = await createWorkflow(db, who("ada"), id, input([email()]), cipher);
    expect(await code(duplicateWorkflow(db, who("eve"), wf, cipher))).toBe("NOT_FOUND");
    expect(await code(duplicateWorkflow(db, who("ada"), "missing", cipher))).toBe("NOT_FOUND");
  });

  it("member cy cannot duplicate a team workflow, admin bob can", async () => {
    await setup();
    const { team } = await import("@/db/schema");
    const [{ id: teamId }] = await db.select({ id: team.id }).from(team);
    const wf = await createTeamWorkflow(db, who("ada"), teamId, input([email()]), cipher);
    expect(await code(duplicateWorkflow(db, who("cy"), wf, cipher))).toBe("NOT_FOUND");
    const copy = await duplicateWorkflow(db, who("bob"), wf, cipher);
    const [row] = await db.select().from(workflow).where(eq(workflow.id, copy.id));
    expect(row).toMatchObject({ teamId, enabled: false, name: "Copy of Extras" });
  });
});
