import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, eventType, membership, routingForm, routingFormResponse, team, user } from "@/db/schema";
import type { RoutingAction } from "@/db/schema/routing";
import { routingFormSchema } from "@/features/routing-forms/schemas";
import { LATEST_RESPONSES, loadRoutingOverview, responseTitles } from "@/features/routing-forms/server/overview";
import { createForm, getManagedForm, getPublicForm, listManageableTeams, RoutingError, setFormDisabled } from "@/features/routing-forms/server/service";
import { resetDatabase, testDatabase } from "./helpers";
import { TeamError, type TeamActor } from "@/features/teams/server/access";

// The team tab's module reads its words through next-intl, which needs a request outside tests.
// Its list's row controls import the server actions, which read the session.
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("server-only", () => ({}));
const { formsOf } = await import("@/features/routing-forms/components/forms-table");
const { loadTeamForms } = await import("@/features/routing-forms/components/team-forms-tab");
const { loadManagedTeam, loadOwnFormPage, loadTeamFormPage } = await import("@/features/routing-forms/server/page");

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: id === "dave" ? "admin" : "user" });

const { db, close } = testDatabase();
afterAll(close);

const DAY = 86_400_000;
const NOW = Date.parse("2026-09-30T12:00:00Z");
const msg = (message: string): RoutingAction => ({ kind: "message", message });

const input = (name: string, fallback: RoutingAction, eventTypeId = "et-demo") =>
  routingFormSchema.parse({
    name,
    fields: [
      { key: "company", label: "Company", type: "text", required: false },
      { key: "size", label: "Team size", type: "select", required: false, options: ["small", "large"] },
    ],
    rules: [{ id: "r1", match: "all", conditions: [{ field: "size", operator: "equals", value: ["large"] }], action: { kind: "event_type", eventTypeId } }],
    fallback,
  });

let respCounter = 0;
async function respond(formId: string, at: number, action: RoutingAction, answers: Record<string, string> = { company: "Acme" }): Promise<string> {
  const id = `resp-${++respCounter}`;
  await db.insert(routingFormResponse).values({ id, formId, answers, trace: [], matchedRuleId: null, action, createdAt: new Date(at) });
  return id;
}

beforeEach(async () => {
  await resetDatabase(db);
  await db.execute(sql`TRUNCATE "team", "event_type", "routing_form", "booking" CASCADE`);
  await db.insert(user).values([
    { id: "alice", name: "Alice", email: "alice@example.com", username: "alice", emailVerified: true, timeZone: "UTC" },
    { id: "bob", name: "Bob", email: "bob@example.com", username: "bob", emailVerified: true, timeZone: "UTC" },
    { id: "carol", name: "Carol", email: "carol@example.com", username: "carol", emailVerified: true, timeZone: "UTC" },
    { id: "dave", name: "Dave", email: "dave@example.com", username: "dave", emailVerified: true, timeZone: "UTC", role: "admin" },
    { id: "eve", name: "Eve", email: "eve@example.com", username: "eve", emailVerified: true, timeZone: "UTC" },
  ]);
  await db.insert(eventType).values([
    { id: "et-demo", ownerUserId: "alice", title: "Product demo", slug: "demo", durationMinutes: 30 },
    { id: "et-intro", ownerUserId: "alice", title: "Intro call", slug: "intro", durationMinutes: 30 },
  ]);
  await db.insert(team).values([
    { id: "t1", name: "Robin Studio", slug: "robin" },
    { id: "t2", name: "Wren Works", slug: "wren" },
  ]);
  await db.insert(eventType).values([
    { id: "et-team", ownerUserId: "bob", teamId: "t1", schedulingType: "collective", title: "Team call", slug: "call", durationMinutes: 30 },
    { id: "et-wren", ownerUserId: "eve", teamId: "t2", schedulingType: "collective", title: "Wren call", slug: "call", durationMinutes: 30 },
  ]);
  // Alice and Bob manage Robin Studio, Carol is only in it; Eve manages Wren Works; Dave is an admin in no team.
  await db.insert(membership).values([
    { teamId: "t1", userId: "alice", isManager: true },
    { teamId: "t1", userId: "bob", isManager: true },
    { teamId: "t1", userId: "carol" },
    { teamId: "t2", userId: "eve", isManager: true },
  ]);
});

describe("loadRoutingOverview (routing forms page)", () => {
  it("returns nothing for a user without forms", async () => {
    expect(await loadRoutingOverview(db, who("carol"), NOW)).toEqual({ forms: [], titles: {}, trend: {}, latest: [] });
  });

  it("resolves route titles and counts 30 days of responses in 3-day buckets", async () => {
    const id = await createForm(
      db,
      who("alice"),
      null,
      input("Lead intake", { kind: "event_type", eventTypeId: "et-intro" }),
    );
    const action = msg("Thanks");
    await respond(id, NOW - 1000, action);
    await respond(id, NOW - 2 * DAY, action);
    await respond(id, NOW - 29 * DAY, action);
    await respond(id, NOW - 31 * DAY, action); // outside the window
    await respond(id, NOW + DAY, action); // in the future: outside

    const overview = await loadRoutingOverview(db, who("alice"), NOW);
    expect(overview.forms.map((f) => f.name)).toEqual(["Lead intake"]);
    expect(overview.titles).toEqual({ "et-demo": "Product demo", "et-intro": "Intro call" });
    expect(overview.trend[id]).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
  });

  it("includes team forms of teams the user manages, not of teams they merely belong to", async () => {
    const teamForm = await createForm(db, who("bob"), "t1", input("Support triage", msg("Hi"), "et-team"));
    await respond(teamForm, NOW - DAY, msg("Hi"));
    const alice = await loadRoutingOverview(db, who("alice"), NOW);
    expect(alice.forms.map((f) => [f.name, f.teamName])).toEqual([["Support triage", "Robin Studio"]]);
    expect(alice.titles).toEqual({ "et-team": "Team call" });
    expect(alice.latest).toHaveLength(1);
    expect((await loadRoutingOverview(db, who("carol"), NOW)).forms).toEqual([]);
  });

  it("lists the latest responses across forms, newest first, with the booking they led to", async () => {
    const a = await createForm(db, who("alice"), null, input("A", msg("Thanks")));
    const b = await createForm(db, who("alice"), null, input("B", msg("Thanks")));
    const bobForm = await createForm(
      db,
      who("bob"),
      null,
      routingFormSchema.parse({ name: "Bob's", fields: [], rules: [], fallback: msg("x") }),
    );
    await respond(bobForm, NOW, msg("x")); // someone else's: never shown
    const booked = await respond(a, NOW - 3 * DAY, { kind: "event_type", eventTypeId: "et-demo" }, { company: "Helio" });
    await respond(b, NOW - DAY, msg("Thanks"), { company: "Lumen" });
    for (let i = 0; i < LATEST_RESPONSES; i++) await respond(a, NOW - (10 + i) * DAY, msg("Thanks"));
    await db.insert(booking).values({
      id: "bk1",
      uid: "uid-1",
      manageTokenHash: "h",
      icalUid: "ical-1",
      eventTypeId: "et-demo",
      organizerId: "alice",
      status: "accepted",
      title: "Product demo with Helio",
      startAt: new Date(NOW + DAY),
      endAt: new Date(NOW + DAY + 1_800_000),
      timeZone: "UTC",
      routingFormResponseId: booked,
    });

    const { latest } = await loadRoutingOverview(db, who("alice"), NOW);
    expect(latest).toHaveLength(LATEST_RESPONSES);
    expect(latest.map((r) => r.answers.company)).toEqual(["Lumen", "Helio", "Acme", "Acme", "Acme"]);
    expect(latest.map((r) => r.bookedEventTitle)).toEqual([null, "Product demo", null, null, null]);
    expect(latest.every((r) => r.formId !== bobForm)).toBe(true);
  });
});

describe("setFormDisabled (the Accepting switch)", () => {
  it("closes and reopens a form for its manager", async () => {
    const id = await createForm(db, who("alice"), null, input("Lead intake", msg("Thanks")));
    await setFormDisabled(db, who("alice"), id, true);
    expect((await getManagedForm(db, who("alice"), id)).disabled).toBe(true);
    expect(await getPublicForm(db, id)).toBeNull();
    await setFormDisabled(db, who("alice"), id, false);
    expect(await getPublicForm(db, id)).not.toBeNull();
  });

  it("lets the team's managers toggle team forms and hides forms from everyone else", async () => {
    const teamForm = await createForm(db, who("bob"), "t1", input("Support", msg("Hi"), "et-team"));
    await setFormDisabled(db, who("alice"), teamForm, true);
    const [row] = await db.select({ disabled: routingForm.disabled }).from(routingForm).where(sql`${routingForm.id} = ${teamForm}`);
    expect(row.disabled).toBe(true);

    const personal = await createForm(db, who("alice"), null, input("Mine", msg("Thanks")));
    await expect(setFormDisabled(db, who("bob"), personal, true)).rejects.toBeInstanceOf(RoutingError);
    await expect(setFormDisabled(db, who("carol"), teamForm, false)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(setFormDisabled(db, who("alice"), "missing", true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await getManagedForm(db, who("alice"), personal)).disabled).toBe(false);
  });
});

describe("where each form is listed: Routing forms for one's own, the team page for a team's", () => {
  async function seedForms() {
    const mine = await createForm(db, who("alice"), null, input("Mine", msg("Thanks")));
    const robin = await createForm(db, who("bob"), "t1", input("Robin intake", msg("Hi"), "et-team"));
    const wren = await createForm(db, who("eve"), "t2", input("Wren intake", msg("Hi"), "et-wren"));
    await respond(robin, NOW - DAY, msg("Hi"));
    await respond(wren, NOW - DAY, msg("Hi"));
    return { mine, robin, wren };
  }

  it("lists only the person's own forms on Routing forms, even for a manager or an admin", async () => {
    const { mine } = await seedForms();
    const alice = formsOf(await loadRoutingOverview(db, who("alice"), NOW), null);
    expect(alice.forms.map((f) => f.id)).toEqual([mine]);
    expect(Object.keys(alice.trend)).toEqual([mine]);
    expect(formsOf(await loadRoutingOverview(db, who("dave"), NOW), null).forms).toEqual([]);
  });

  it("lists a team's forms, and only them, for its manager", async () => {
    const { robin } = await seedForms();
    const tab = await loadTeamForms(db, who("alice"), "t1", NOW);
    expect(tab.forms.map((f) => f.id)).toEqual([robin]);
    expect(tab.trend[robin]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(tab.titles).toMatchObject({ "et-team": "Team call" });
  });

  it("lists any team's forms for an admin who is not in the team", async () => {
    const { robin, wren } = await seedForms();
    expect((await loadTeamForms(db, who("dave"), "t1", NOW)).forms.map((f) => f.id)).toEqual([robin]);
    expect((await loadTeamForms(db, who("dave"), "t2", NOW)).forms.map((f) => f.id)).toEqual([wren]);
  });

  it("refuses a team member who does not manage it, someone outside it, and an app acting for an admin", async () => {
    await seedForms();
    await expect(loadTeamForms(db, who("carol"), "t1", NOW)).rejects.toEqual(new TeamError("FORBIDDEN"));
    await expect(loadTeamForms(db, who("eve"), "t1", NOW)).rejects.toEqual(new TeamError("NOT_FOUND"));
    await expect(loadTeamForms(db, { id: "dave", role: "admin", viaApp: true }, "t1", NOW)).rejects.toEqual(new TeamError("NOT_FOUND"));
  });

  it("reads team forms only of the teams the person runs", async () => {
    expect((await listManageableTeams(db, who("alice"))).map((t) => t.id)).toEqual(["t1"]);
    expect(await listManageableTeams(db, who("carol"))).toEqual([]);
    expect((await listManageableTeams(db, who("dave"))).map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  it("lets a manager open, see the responses of and change the team's form, and a plain member none of it", async () => {
    const { robin } = await seedForms();
    expect((await getManagedForm(db, who("alice"), robin)).teamId).toBe("t1");
    await expect(getManagedForm(db, who("carol"), robin)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createForm(db, who("carol"), "t1", input("Sneaky", msg("x"), "et-team"))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("where each form opens: one's own under Routing forms, a team's under its team", () => {
  async function seedForms() {
    const mine = await createForm(db, who("alice"), null, input("Mine", msg("Thanks")));
    const robin = await createForm(db, who("bob"), "t1", input("Robin intake", msg("Hi"), "et-team"));
    const wren = await createForm(db, who("eve"), "t2", input("Wren intake", msg("Hi"), "et-wren"));
    await respond(robin, NOW - DAY, msg("Hi"));
    return { mine, robin, wren };
  }

  it("opens one's own form at /routing-forms/<id>, and refuses a team's form there, even for its manager", async () => {
    const { mine, robin } = await seedForms();
    expect((await loadOwnFormPage(db, who("alice"), mine)).form.id).toBe(mine);
    await expect(loadOwnFormPage(db, who("alice"), robin)).rejects.toEqual(new RoutingError("NOT_FOUND"));
    await expect(loadOwnFormPage(db, who("dave"), robin)).rejects.toEqual(new RoutingError("NOT_FOUND"));
    await expect(loadOwnFormPage(db, who("bob"), mine)).rejects.toEqual(new RoutingError("NOT_FOUND"));
  });

  it("opens a team's form under its team for a manager, with its responses and the team", async () => {
    const { robin } = await seedForms();
    const page = await loadTeamFormPage(db, who("alice"), "t1", robin);
    expect(page.form.id).toBe(robin);
    expect(page.rows).toHaveLength(1);
    expect(page.team).toEqual({ id: "t1", name: "Robin Studio" });
    expect(page.viewer).toEqual({ admin: false, manager: true, inTeam: true });
  });

  it("opens any team's form for an admin who is not in the team", async () => {
    const { robin, wren } = await seedForms();
    expect((await loadTeamFormPage(db, who("dave"), "t1", robin)).viewer).toEqual({ admin: true, manager: false, inTeam: false });
    expect((await loadTeamFormPage(db, who("dave"), "t2", wren)).form.id).toBe(wren);
  });

  it("refuses a plain member, an outsider and an app acting for an admin before reading the form", async () => {
    const { robin } = await seedForms();
    await expect(loadTeamFormPage(db, who("carol"), "t1", robin)).rejects.toEqual(new TeamError("FORBIDDEN"));
    await expect(loadTeamFormPage(db, who("eve"), "t1", robin)).rejects.toEqual(new TeamError("NOT_FOUND"));
    await expect(loadTeamFormPage(db, { id: "dave", role: "admin", viaApp: true }, "t1", robin)).rejects.toEqual(new TeamError("NOT_FOUND"));
  });

  it("refuses a form of another team, a personal form and a missing one under a team", async () => {
    const { mine, robin, wren } = await seedForms();
    // Dave, an admin, may run both teams; Wren's form still does not open under Robin Studio.
    await expect(loadTeamFormPage(db, who("dave"), "t1", wren)).rejects.toEqual(new RoutingError("NOT_FOUND"));
    await expect(loadTeamFormPage(db, who("dave"), "t2", robin)).rejects.toEqual(new RoutingError("NOT_FOUND"));
    await expect(loadTeamFormPage(db, who("alice"), "t1", wren)).rejects.toEqual(new RoutingError("NOT_FOUND"));
    await expect(loadTeamFormPage(db, who("alice"), "t1", mine)).rejects.toEqual(new RoutingError("NOT_FOUND"));
    await expect(loadTeamFormPage(db, who("alice"), "t1", "missing")).rejects.toEqual(new RoutingError("NOT_FOUND"));
  });

  it("lets only the team's managers and an admin make a new team form under the team", async () => {
    expect((await loadManagedTeam(db, who("alice"), "t1")).team).toEqual({ id: "t1", name: "Robin Studio" });
    expect((await loadManagedTeam(db, who("dave"), "t2")).viewer.admin).toBe(true);
    await expect(loadManagedTeam(db, who("carol"), "t1")).rejects.toEqual(new TeamError("FORBIDDEN"));
    await expect(loadManagedTeam(db, who("eve"), "t1")).rejects.toEqual(new TeamError("NOT_FOUND"));
    await expect(loadManagedTeam(db, who("alice"), "missing")).rejects.toBeInstanceOf(TeamError);
  });
});

describe("responseTitles (a form's Responses tab)", () => {
  it("names the event types the responses went to; a deleted one is left out", async () => {
    const id = await createForm(db, who("alice"), null, input("Lead intake", msg("Thanks")));
    await respond(id, NOW - DAY, { kind: "event_type", eventTypeId: "et-demo" });
    await respond(id, NOW - DAY, { kind: "event_type", eventTypeId: "et-demo" });
    await respond(id, NOW - DAY, { kind: "event_type", eventTypeId: "et-gone" });
    await respond(id, NOW - DAY, msg("Thanks"));
    const { rows } = await loadOwnFormPage(db, who("alice"), id);
    expect(await responseTitles(db, rows)).toEqual({ "et-demo": "Product demo" });
    expect(await responseTitles(db, [])).toEqual({});
  });
});
