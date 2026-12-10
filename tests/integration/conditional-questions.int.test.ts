import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, eventType } from "@/db/schema";
import { createEventType, getEventType } from "@/features/event-types/server/service";
import { createTeamEventType, setManaged } from "@/features/teams/server/event-types";
import { booker, form, MON, NOW, managedWorld } from "./team-fixtures";
import { testDatabase } from "./helpers";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/security/public-limits", () => ({ clientIp: () => "203.0.113.7", overLimit: async () => false, overAddressLimit: async () => false }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test", CAPTCHA: "none", JITSI_BASE_URL: "https://meet.jit.si", meetingServer: null }) }));
vi.mock("@/lib/crypto/encryption", async (orig) => ({ ...(await orig<typeof import("@/lib/crypto/encryption")>()), cipherFromEnv: () => ({ encrypt: (s: string) => s, decrypt: (s: string) => s }) }));
vi.mock("@/lib/jobs/enqueue", () => ({ enqueue: async () => "job" }));

const { createBookingAction } = await import("@/features/bookings/server/public-actions");

const question = (key: string, extra: Record<string, unknown> = {}) => ({
  key,
  type: "short_text",
  label: key,
  placeholder: null,
  required: false,
  hidden: false,
  options: [],
  ...extra,
});
const size = question("size", { type: "select", options: ["1-10", "50+"], required: true });
const budget = question("budget", { required: true, condition: { questionKey: "size", operator: "equals", value: ["50+"] } });

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => vi.useRealTimers());

describe("conditional booking questions (EVT-021)", () => {
  it("saving an event type and reading it back returns the condition", async () => {
    await managedWorld(db);
    const id = await createEventType(db, "ada", form({ questions: [size, budget] }), { defaultReminder: false });
    const view = (await getEventType(db, "ada", id))!;
    expect(view.questions.map((q) => q.condition)).toEqual([null, { questionKey: "size", operator: "equals", value: ["50+"] }]);
  });

  it("a managed template with locked questions copies the condition", async () => {
    const teamId = await managedWorld(db);
    const id = await createTeamEventType(db, who("ada"), teamId, "managed", form({ questions: [size, budget] }));
    await setManaged(db, who("ada"), teamId, id, {
      lockedFields: ["questions"],
      assignees: ["cy"],
      assignAll: false,
      now: NOW,
    });
    const [copy] = await db.select().from(eventType).where(and(eq(eventType.parentId, id), eq(eventType.ownerUserId, "cy")));
    const view = (await getEventType(db, "cy", copy.id))!;
    expect(view.questions.find((q) => q.key === "budget")?.condition).toEqual({ questionKey: "size", operator: "equals", value: ["50+"] });
  });

  async function book(responses: Record<string, unknown>) {
    await managedWorld(db);
    await createEventType(db, "ada", form({ questions: [size, budget] }), { defaultReminder: false });
    return createBookingAction({
      username: "ada",
      slug: "intro",
      start: MON("10:00"),
      duration: 30,
      booker: booker(),
      idempotencyKey: crypto.randomUUID(),
      responses,
    });
  }
  const stored = async () => (await db.select().from(booking))[0]?.responses;

  it("stores no answer for a hidden question and does not require it", async () => {
    const result = await book({ size: "1-10", budget: "10k" });
    expect(result.ok).toBe(true);
    expect(await stored()).toEqual({ size: "1-10" });
  });

  it("requires and stores the answer once the condition matches", async () => {
    const missing = await book({ size: "50+" });
    expect(missing).toMatchObject({ ok: false, fieldErrors: { "answers.budget": expect.any(String) } });
    const ok = await book({ size: "50+", budget: "10k" });
    expect(ok.ok).toBe(true);
    expect(await stored()).toEqual({ size: "50+", budget: "10k" });
  });
});

