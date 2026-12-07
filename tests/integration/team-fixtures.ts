import { eq, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { membership, user } from "@/db/schema";
import { installApp } from "@/features/apps/server/service";
import { DEFAULT_EVENT_TYPE, eventTypeFormSchema } from "@/features/event-types/schemas";
import { ensureDefaultSchedule } from "@/features/schedules/server/service";
import { TeamError, type TeamActor } from "@/features/teams/server/access";
import { createTeam } from "@/features/teams/server/service";
import { resetDatabase } from "./helpers";

/** Shared setup for the team suites: a team "acme" with an owner, an admin and two members. */

export const NOW = Date.parse("2026-10-01T08:00:00Z"); // Thursday
export const MON = (hhmm: string) => Date.parse(`2026-10-05T${hhmm}:00Z`);
export const booker = (n = 1) => ({ name: `Booker ${n}`, email: `b${n}@example.com`, timeZone: "UTC", locale: "en" });
export const form = (patch: Record<string, unknown> = {}) =>
  eventTypeFormSchema.parse({ ...DEFAULT_EVENT_TYPE, title: "Intro", slug: "intro", minNoticeMinutes: 0, ...patch });

export async function person(db: Database, id: string, name: string, extra: Partial<typeof user.$inferInsert> = {}) {
  await db.insert(user).values({ id, name, email: `${id}@example.com`, username: id, emailVerified: true, timeZone: "UTC", ...extra });
  await ensureDefaultSchedule(db, id, "UTC");
}

/** "ada" owner, "bob" admin, "cy" and "dee" members of team "acme"; "eve" is an outsider. */
export async function world(db: Database): Promise<string> {
  await resetDatabase(db);
  await db.execute(sql`TRUNCATE "team", "booking", "schedule", "event_type", "workflow" CASCADE`);
  for (const [id, name] of [["ada", "Ada"], ["bob", "Bob"], ["cy", "Cy"], ["dee", "Dee"], ["eve", "Eve"]]) await person(db, id, name);
  const teamId = await createTeam(db, "ada", { name: "Acme", slug: "acme", logoUrl: null, brandColor: null });
  await db.insert(membership).values([
    { teamId, userId: "bob", role: "admin" },
    { teamId, userId: "cy", role: "member" },
    { teamId, userId: "dee", role: "member" },
  ]);
  return teamId;
}

/** "OK", or the error code a promise rejects with. */
export async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "OK";
  } catch (e) {
    if (e instanceof TeamError) return e.detail ? `${e.code}:${e.detail}` : e.code;
    if (e instanceof Error && "code" in e) return String((e as { code: string }).code);
    throw e;
  }
}

/**
 * `world` with the team run by managers: "ada" and "bob" are team members who manage it, "cy" and
 * "dee" plain members, "eve" an outsider. For suites about how a team works rather than who may
 * decide what the team is (that needs a server admin: `adminActor`).
 */
export async function managedWorld(db: Database): Promise<string> {
  const teamId = await world(db);
  await manager(db, teamId, "ada");
  await manager(db, teamId, "bob");
  return teamId;
}

/**
 * `managedWorld` where "ada" is also a server admin, for suites that use her for what only an admin
 * decides: the team's identity and people, another team, workflow webhook steps.
 */
export async function adminWorld(db: Database): Promise<string> {
  const teamId = await managedWorld(db);
  await adminActor(db, "ada");
  return teamId;
}

/** Makes `userId` a manager of the team, adding them as a member first when they are not in it. */
export async function manager(db: Database, teamId: string, userId: string): Promise<void> {
  await db
    .insert(membership)
    .values({ teamId, userId, role: "member", isManager: true })
    .onConflictDoUpdate({ target: [membership.teamId, membership.userId], set: { isManager: true } });
}

/** Makes the account a server admin and returns it as the actor of a team check. */
export async function adminActor(db: Database, id: string): Promise<TeamActor> {
  await db.update(user).set({ role: "admin" }).where(eq(user.id, id));
  return { id, role: "admin" };
}

/** The headers that authenticate one API caller. */
export type ApiAuth = { authorization: string; "librecal-act-as": string };

/**
 * Request headers that authenticate API calls as `userId` with the given scopes: a freshly
 * installed app acting for the person by their (verified) email address.
 */
export async function apiAuth(db: Database, userId: string, scopes: string[]): Promise<ApiAuth> {
  const [person] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  const { secret } = await installApp(db, { name: "test", scopes, createdBy: null, now: Date.now() });
  return { authorization: `Bearer ${secret}`, "librecal-act-as": person.email };
}
