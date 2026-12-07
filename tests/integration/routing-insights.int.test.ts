import { count } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, routingForm, routingFormResponse } from "@/db/schema";
import type { RoutingRule } from "@/db/schema/routing";
import type { QueryRange } from "@/features/insights/server/queries";
import { routingByHost, routingByRoute, routingFunnel } from "@/features/insights/server/routing";
import { previewRouting } from "@/features/routing-forms/server/preview";
import { attributeInputSchema } from "@/features/attributes/schemas";
import { listAttributes, saveAttribute, setMemberAttributes } from "@/features/attributes/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { testDatabase } from "./helpers";
import { code, form, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

const session = vi.hoisted(() => ({ userId: "bob" }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: session.userId }) }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));

const d = (s: string) => Date.parse(`${s}Z`);
const WEEK: QueryRange = { start: d("2026-10-05T00:00:00"), end: d("2026-10-12T00:00:00"), tz: "UTC" };
const team = (teamId: string) => ({ kind: "team", teamId, memberId: null }) as const;
const self = (userId: string) => ({ kind: "self", userId }) as const;
const host = (userId: string) => ({ userId, isFixed: false, weight: 100, priority: 2 });

let teamId: string;
let rr: string;
let seq = 0;

const rule = (id: string, region: string): RoutingRule => ({
  id,
  match: "all",
  conditions: [{ field: "region", operator: "equals", value: [region] }],
  action: { kind: "event_type", eventTypeId: rr },
  hostFilter: null,
});

async function putForm(id: string, owner: string, team: string | null, rules: RoutingRule[]) {
  await db.insert(routingForm).values({
    id,
    ownerUserId: owner,
    teamId: team,
    name: `Form ${id}`,
    fields: [{ key: "region", label: "Region", type: "select", required: true, options: ["EMEA", "APAC", "AMER"] }],
    rules,
    fallback: { kind: "message", message: "No route" },
  });
}

type Resp = { form: string; rule: string | null; hosts?: string[]; hostFallback?: boolean; at?: string };
async function respond(r: Resp): Promise<string> {
  const id = `resp${++seq}`;
  await db.insert(routingFormResponse).values({
    id,
    formId: r.form,
    answers: { region: "EMEA" },
    trace: [],
    matchedRuleId: r.rule,
    action: r.rule ? { kind: "event_type", eventTypeId: rr } : { kind: "message", message: "No route" },
    routedHosts: r.hosts ? r.hosts.map((userId) => ({ userId, weight: null })) : null,
    usedHostFallback: r.hostFallback ?? false,
    createdAt: new Date(d(r.at ?? "2026-10-06T10:00:00")),
  });
  return id;
}

async function book(responseId: string, organizer: string, status: "accepted" | "cancelled" | "pending" = "accepted", rescheduled = false) {
  const n = ++seq;
  const start = new Date(d("2026-10-20T09:00:00"));
  await db.insert(booking).values({
    id: `bk${n}`,
    uid: `uid${n}`,
    manageTokenHash: `h${n}`,
    icalUid: `ical${n}`,
    eventTypeId: rr,
    organizerId: organizer,
    status,
    title: "Meeting",
    startAt: start,
    endAt: new Date(start.getTime() + 30 * 60_000),
    timeZone: "UTC",
    rescheduled,
    routingFormResponseId: responseId,
  });
}

beforeEach(async () => {
  teamId = await managedWorld(db);
  rr = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr", title: "Round robin" }));
  await setHosts(db, who("ada"), teamId, rr, {
    hosts: [host("bob"), host("cy"), host("dee")],
    roundRobinWindowDays: 30,
  });
  await putForm("f1", "ada", teamId, [rule("r1", "EMEA"), rule("r2", "APAC")]);
  const a = await respond({ form: "f1", rule: "r1", hosts: ["bob", "cy"] });
  const b = await respond({ form: "f1", rule: "r1", hosts: ["bob", "cy"] });
  await respond({ form: "f1", rule: "r1", hosts: ["cy"] });
  await respond({ form: "f1", rule: "r2", hosts: ["dee"], hostFallback: true });
  await respond({ form: "f1", rule: "r2", hosts: ["dee"] });
  await respond({ form: "f1", rule: null });
  await book(a, "bob");
  await book(b, "cy", "pending");
});

describe("routing insights (RTE-008)", () => {
  it("counts the funnel of a team form", async () => {
    const [row] = await routingFunnel(db, team(teamId), WEEK, null);
    expect(row).toEqual({ formId: "f1", formName: "Form f1", submissions: 6, routedToEvent: 5, booked: 2, fallbackHit: 1, hostFallback: 1 });
  });

  it("splits the funnel by route, the fallback labelled as such", async () => {
    const rows = await routingByRoute(db, team(teamId), WEEK, null);
    const by = Object.fromEntries(rows.map((r) => [r.ruleId ?? "fallback", r]));
    expect(by.r1).toMatchObject({ label: "Round robin", submissions: 3, routedToEvent: 3, booked: 2, fallbackHit: 0, hostFallback: 0 });
    expect(by.r2).toMatchObject({ submissions: 2, routedToEvent: 2, booked: 0, fallbackHit: 0, hostFallback: 1 });
    expect(by.fallback).toMatchObject({ label: "Fallback", submissions: 1, routedToEvent: 0, booked: 0, fallbackHit: 1 });
  });

  it("counts routed and booked per host", async () => {
    const rows = await routingByHost(db, team(teamId), WEEK, null);
    expect(rows.map((r) => [r.userId, r.name, r.routed, r.booked])).toEqual([
      ["cy", "Cy", 3, 1],
      ["bob", "Bob", 2, 1],
      ["dee", "Dee", 2, 0],
    ]);
  });

  it("ignores responses outside the range and other forms when one is chosen", async () => {
    await putForm("f2", "ada", teamId, []);
    await respond({ form: "f2", rule: null });
    await respond({ form: "f1", rule: null, at: "2026-09-01T10:00:00" });
    const only = await routingFunnel(db, team(teamId), WEEK, "f1");
    expect(only.map((r) => [r.formId, r.submissions])).toEqual([["f1", 6]]);
    expect((await routingFunnel(db, team(teamId), WEEK, null)).map((r) => r.formId).sort()).toEqual(["f1", "f2"]);
  });

  it("does not count a cancelled booking as booked, but a rescheduled one", async () => {
    const x = await respond({ form: "f1", rule: "r2", hosts: ["dee"] });
    await book(x, "dee", "cancelled");
    expect((await routingFunnel(db, team(teamId), WEEK, null))[0].booked).toBe(2);
    const y = await respond({ form: "f1", rule: "r2", hosts: ["dee"] });
    await book(y, "dee", "cancelled", true);
    expect((await routingFunnel(db, team(teamId), WEEK, null))[0].booked).toBe(3);
  });

  it("keeps personal forms in their owner's self scope only", async () => {
    await putForm("mine", "bob", null, []);
    await respond({ form: "mine", rule: null });
    expect((await routingFunnel(db, self("bob"), WEEK, null)).map((r) => r.formId)).toEqual(["mine"]);
    expect(await routingFunnel(db, self("ada"), WEEK, null)).toEqual([]);
  });
});

describe("previewRouting", () => {
  const answers = { region: "EMEA" };

  it("returns the route's outcome and stores nothing", async () => {
    const regionId = await saveAttribute(
      db,
      who("ada"),
      teamId,
      null,
      attributeInputSchema.parse({
        name: "Region",
        slug: "region",
        type: "multi_select",
        options: [{ value: "EMEA" }, { value: "APAC" }],
      }),
    );
    const emea = (await listAttributes(db, who("ada"), teamId))
      .find((a) => a.id === regionId)!
      .options.find((o) => o.value === "EMEA")!.id;
    await setMemberAttributes(db, who("ada"), teamId, "bob", [
      { attributeId: regionId, optionId: emea, value: null, weight: null },
    ]);
    const filter = { match: "all" as const, conditions: [{ attributeId: regionId, operator: "in" as const, value: { kind: "field" as const, fieldKey: "region" } }] };
    await putForm("hf", "ada", teamId, [{ ...rule("h1", "EMEA"), hostFilter: { filter, fallback: null, weightAttributeId: null } }]);
    const before = await db.select({ n: count() }).from(routingFormResponse);
    const out = await previewRouting(db, who("bob"), "hf", answers);
    expect(out.matchedRuleId).toBe("h1");
    expect(out.action).toEqual({ kind: "event_type", eventTypeId: rr });
    expect(out.trace).toEqual([{ ruleId: "h1", matched: true }]);
    expect(out.hosts?.map((h) => h.name).sort()).toEqual(["Bob"]);
    expect(out.usedHostFallback).toBe(false);
    const after = await db.select({ n: count() }).from(routingFormResponse);
    expect(after[0].n).toBe(before[0].n);
  });

  it("has no hosts for a route without a host filter, and the fallback for no match", async () => {
    expect((await previewRouting(db, who("ada"), "f1", answers)).hosts).toBeNull();
    const miss = await previewRouting(db, who("ada"), "f1", { region: "AMER" });
    expect(miss.matchedRuleId).toBeNull();
    expect(miss.action.kind).toBe("message");
  });

  it("reports invalid answers", async () => {
    expect(await code(previewRouting(db, who("ada"), "f1", { region: "MARS" }))).toBe("INVALID_ANSWERS");
  });

  it("refuses non-admins, outsiders and other users' personal forms", async () => {
    expect(await code(previewRouting(db, who("cy"), "f1", answers))).toBe("FORBIDDEN");
    expect(await code(previewRouting(db, who("eve"), "f1", answers))).toBe("NOT_FOUND");
    await putForm("mine", "bob", null, []);
    expect(await code(previewRouting(db, who("ada"), "mine", answers))).toBe("NOT_FOUND");
  });
});

describe("GET /api/insights/routing-*", () => {
  async function get(kind: string, qs: Record<string, string> = {}) {
    const { GET } = await import("@/app/api/insights/[kind]/route");
    const url = `http://localhost/api/insights/${kind}?${new URLSearchParams({ from: "2026-10-05", to: "2026-10-11", ...qs })}`;
    return GET(new Request(url), { params: Promise.resolve({ kind }) } as never);
  }

  it("serves the funnel as CSV with a header row", async () => {
    session.userId = "bob";
    const res = await get("routing-forms", { teamId });
    expect(res.status).toBe(200);
    const lines = (await res.text()).trimEnd().split("\r\n");
    expect(lines[0]).toBe("formId,formName,submissions,routedToEvent,booked,fallbackHit,hostFallback");
    expect(lines[1]).toBe("f1,Form f1,6,5,2,1,1");
  });

  it("serves routes and hosts, and refuses members for a team", async () => {
    session.userId = "bob";
    expect((await get("routing-routes", { teamId, formId: "f1" })).status).toBe(200);
    expect((await get("routing-hosts", { teamId })).status).toBe(200);
    session.userId = "cy";
    expect((await get("routing-forms", { teamId })).status).toBe(403);
  });
});
