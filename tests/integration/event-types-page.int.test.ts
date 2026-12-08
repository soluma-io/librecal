import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createEventType, findPublicEventType, findPublicHost } from "@/features/event-types/server/service";
import { countTeamWeekBookings, countWeekBookings, listMyTeamEventTypes } from "@/features/event-types/server/list";
import { createTeamEventType, setHosts, setManaged } from "@/features/teams/server/event-types";
import { createTeam } from "@/features/teams/server/service";
import { membership } from "@/db/schema";
import { testDatabase } from "./helpers";
import { form, managedWorld, manager, person } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

const at = (iso: string) => Date.parse(iso);
const NOW = at("2026-10-01T10:10:00Z"); // Thursday
const booker = { name: "Grace", email: "grace@example.com", timeZone: "UTC", locale: "en" };

let teamId = "";
let introId = "";
let demoId = "";
let roundRobinId = "";

beforeAll(async () => {
  teamId = await managedWorld(db); // ada and bob manage, cy + dee members, eve outsider
  introId = await createEventType(db, "ada", form({ title: "Intro", slug: "intro" }));
  demoId = await createEventType(db, "ada", form({ title: "Demo", slug: "demo" }));

  const host = (await findPublicHost(db, "ada"))!;
  const intro = (await findPublicEventType(db, host.id, "intro"))!;
  const demo = (await findPublicEventType(db, host.id, "demo"))!;
  const book = (eventType: typeof intro, start: string) =>
    createBooking(db, {
      host,
      eventType,
      start: at(start),
      durationMin: 30,
      booker,
      guests: [],
      now: at("2026-09-20T08:00:00Z"),
    });
  await book(intro, "2026-09-24T10:00:00Z"); // last week
  await book(intro, "2026-09-28T09:00:00Z"); // Monday this week
  await book(intro, "2026-10-01T09:00:00Z");
  await book(demo, "2026-10-02T15:00:00Z"); // Friday
  await book(demo, "2026-10-05T09:00:00Z"); // next week

  roundRobinId = await createTeamEventType(
    db,
    who("ada"),
    teamId,
    "round_robin",
    form({ title: "Discovery", slug: "discovery" }),
  );
  await setHosts(db, who("ada"), teamId, roundRobinId, {
    hosts: [
      { userId: "ada", isFixed: false, weight: 100, priority: 2 },
      { userId: "cy", isFixed: false, weight: 100, priority: 2 },
    ],
    roundRobinWindowDays: 30,
  });
  await createTeamEventType(
    db,
    who("ada"),
    teamId,
    "collective",
    form({
      title: "Review",
      slug: "review",
      durationMinutes: 45,
      hidden: true,
      locations: [
        { kind: "in_person", value: "Main Street 1" },
        { kind: "link", value: "https://meet.example.com/review" },
      ],
    }),
  );
  const other = await createTeam(db, "eve", { name: "Zeta", slug: "zeta", logoUrl: null, brandColor: null });
  await manager(db, other, "eve");
  await createTeamEventType(db, who("eve"), other, "collective", form({ title: "Secret", slug: "secret" }));
});

describe("countWeekBookings", () => {
  it("counts this week's active bookings per event type in the host's week", async () => {
    expect(await countWeekBookings(db, "ada", { now: NOW, timeZone: "UTC", weekStart: 1 })).toEqual({
      [introId]: 2,
      [demoId]: 1,
    });
  });

  it("follows the host's week start", async () => {
    // Weeks starting Thursday: Oct 1 – Oct 7 drops Monday's intro and picks up next Monday's demo.
    expect(await countWeekBookings(db, "ada", { now: NOW, timeZone: "UTC", weekStart: 4 })).toEqual({
      [introId]: 1,
      [demoId]: 2,
    });
  });

  it("shows nothing to another user", async () => {
    expect(await countWeekBookings(db, "eve", { now: NOW, timeZone: "UTC", weekStart: 1 })).toEqual({});
  });
});

describe("listMyTeamEventTypes", () => {
  it("lists a member the team event types they host, read only", async () => {
    const list = await listMyTeamEventTypes(db, who("cy"));
    expect(list.map((t) => t.title)).toEqual(["Discovery"]);
    expect(list[0]).toMatchObject({
      id: roundRobinId,
      teamId,
      teamName: "Acme",
      schedulingType: "round_robin",
      canEdit: false,
      isHost: true,
      hosts: ["Ada", "Cy"],
    });
    expect(await listMyTeamEventTypes(db, who("dee"))).toEqual([]);
  });

  it("lists a manager every team event type with edit rights", async () => {
    const list = await listMyTeamEventTypes(db, who("bob"));
    expect(list.map((t) => t.title)).toEqual(["Discovery", "Review"]);
    expect(list[1]).toMatchObject({ schedulingType: "collective", durationMinutes: 45, isHost: false, hosts: [] });
    expect(list.every((t) => t.canEdit)).toBe(true);
  });

  it("carries what the row shows: the booking page's slugs, the locations in order and whether it is hidden", async () => {
    const [discovery, review] = await listMyTeamEventTypes(db, who("bob"));
    expect(discovery).toMatchObject({ slug: "discovery", teamSlug: "acme", hidden: false, locations: [] });
    expect(review).toMatchObject({
      slug: "review",
      teamSlug: "acme",
      hidden: true,
      locations: [
        { kind: "in_person", value: "Main Street 1" },
        { kind: "link", value: "https://meet.example.com/review" },
      ],
    });
  });

  it("never shows another team's event types", async () => {
    expect((await listMyTeamEventTypes(db, who("ada"))).map((t) => t.title)).toEqual(["Discovery", "Review"]);
    expect((await listMyTeamEventTypes(db, who("eve"))).map((t) => t.title)).toEqual(["Secret"]);
    expect(await listMyTeamEventTypes(db, who("bob"))).toHaveLength(2);
  });
});

describe("countTeamWeekBookings", () => {
  const week = { now: NOW, timeZone: "UTC", weekStart: 1 };
  const bookTeam = async (team: string, slug: string, start: string, n: number) => {
    const target = (await resolveBookingTarget(db, { team, slug }))!;
    await createBooking(db, {
      host: target.host,
      hosts: target.hosts,
      hostsLabel: target.displayName,
      eventType: target.eventType,
      start: at(start),
      durationMin: 30,
      booker: { ...booker, email: `b${n}@example.com` },
      guests: [],
      now: at("2026-09-20T08:00:00Z"),
    });
  };
  const roundRobin = (userId: string) =>
    setHosts(db, who("ada"), teamId, roundRobinId, {
      hosts: [{ userId, isFixed: false, weight: 100, priority: 2 }],
      roundRobinWindowDays: 30,
    });

  let templateId = "";

  beforeAll(async () => {
    // Discovery this week: one booking Cy hosts, one Dee hosts; one more of Cy's next week.
    await roundRobin("cy");
    await bookTeam("acme", "discovery", "2026-09-29T11:00:00Z", 1);
    await bookTeam("acme", "discovery", "2026-10-05T11:00:00Z", 2);
    await roundRobin("dee");
    await bookTeam("acme", "discovery", "2026-09-30T11:00:00Z", 3);
    await setHosts(db, who("ada"), teamId, roundRobinId, {
      hosts: [
        { userId: "ada", isFixed: false, weight: 100, priority: 2 },
        { userId: "cy", isFixed: false, weight: 100, priority: 2 },
      ],
      roundRobinWindowDays: 30,
    });

    // A team of its own with a managed event type: Gus books through his copy of it.
    await person(db, "fay", "Fay");
    await person(db, "gus", "Gus");
    const kappa = await createTeam(db, "fay", { name: "Kappa", slug: "kappa", logoUrl: null, brandColor: null });
    await manager(db, kappa, "fay");
    await db.insert(membership).values({ teamId: kappa, userId: "gus" });
    templateId = await createTeamEventType(db, who("fay"), kappa, "managed", form({ title: "Onboarding", slug: "onboarding" }));
    await setManaged(db, who("fay"), kappa, templateId, { lockedFields: [], assignees: ["gus"], now: at("2026-09-20T08:00:00Z") });
    const gus = (await findPublicHost(db, "gus"))!;
    const copy = (await findPublicEventType(db, gus.id, "onboarding"))!;
    await createBooking(db, {
      host: gus,
      eventType: copy,
      start: at("2026-09-30T13:00:00Z"),
      durationMin: 30,
      booker,
      guests: [],
      now: at("2026-09-20T08:00:00Z"),
    });
  });

  it("counts every booking of the week for someone who runs the team", async () => {
    const types = await listMyTeamEventTypes(db, who("bob"));
    expect(await countTeamWeekBookings(db, "bob", types, week)).toEqual({ [roundRobinId]: 2 });
  });

  it("counts only the bookings a host-only member hosts", async () => {
    const types = await listMyTeamEventTypes(db, who("cy"));
    expect(await countTeamWeekBookings(db, "cy", types, week)).toEqual({ [roundRobinId]: 1 });
    expect(await countTeamWeekBookings(db, "cy", types, { ...week, weekStart: 4 })).toEqual({ [roundRobinId]: 1 });
  });

  it("counts a managed event type's bookings through the members' copies", async () => {
    const types = await listMyTeamEventTypes(db, who("fay"));
    expect(types.map((t) => t.title)).toEqual(["Onboarding"]);
    expect(await countTeamWeekBookings(db, "fay", types, week)).toEqual({ [templateId]: 1 });
  });

  it("counts nothing without team event types", async () => {
    expect(await countTeamWeekBookings(db, "eve", [], week)).toEqual({});
  });
});
