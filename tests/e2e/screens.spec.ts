import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { type Browser, type BrowserContextOptions, expect, type Page, test } from "@playwright/test";
import { Pool } from "pg";
import { signUpVerified, waitForHydration } from "./helpers";

/**
 * Design compare screenshots for the organization pages and the view tabs. Skipped unless
 * COMPARE_DIR is set; it writes `<screen>-<width>-<light|dark>.png` there and nothing else:
 *   COMPARE_DIR=/some/folder npx playwright test tests/e2e/screens.spec.ts --project=chromium
 * Every screen is taken at 390, 768 and 1440 px, light and dark. One admin, one manager and one
 * member sign up; the rest (teams, bookings, webhooks, apps, schedules, forms, attributes) is
 * written straight to the database, so the screens show filled pages. COMPARE_SET picks another
 * set: `ia` (every main screen per role) or `admin` (administration and security).
 */

const OUT = process.env.COMPARE_DIR ? path.resolve(process.env.COMPARE_DIR) : "";
const TZ = "Europe/Berlin";
/** COMPARE_WIDTHS and COMPARE_SCHEMES (comma lists) narrow the set, e.g. "390,1440" and "light". */
const only = <T extends string | number>(all: readonly T[], env: string | undefined): readonly T[] =>
  env ? all.filter((v) => env.split(",").map((x) => x.trim()).includes(String(v))) : all;
const WIDTHS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
].filter((w) => only<number>([390, 768, 1440], process.env.COMPARE_WIDTHS).includes(w.width));
const SCHEMES = only(["light", "dark"] as const, process.env.COMPARE_SCHEMES);
/** Below this width the panel is a drawer (the shell's `wide` breakpoint). */
const WIDE = 1024;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test.skip(!OUT, "Set COMPARE_DIR to take the design compare screenshots");
test.describe.configure({ mode: "serial" });

type Persona = "admin" | "manager" | "member" | "booker";
type World = {
  state: Record<Persona, BrowserContextOptions["storageState"]>;
  usernames: Record<"manager" | "member", string>;
  teamSlug: string;
  intro: string;
  ids: Record<Exclude<Persona, "booker">, string>;
  team: string;
  otherTeam: string;
  teamType: string;
  form: string;
  teamSchedule: string;
  attribute: string;
  app: string;
  joinPath: string;
};
let world: World;

let pool: Pool | undefined;
async function sql<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  pool ??= new Pool({ connectionString: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL, max: 2 });
  return (await pool.query(text, values)).rows as T[];
}
test.afterAll(async () => {
  await pool?.end();
  pool = undefined;
});

const id = () => randomUUID();
/** A column that exists before the organization model's clean-up and not after it. */
const hasColumn = async (table: string, column: string) =>
  (await sql(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).length > 0;

/** A readable value, unless an earlier run on this database took it. */
async function free(table: string, column: string, wanted: string, tag: string) {
  const taken = await sql(`SELECT 1 FROM "${table}" WHERE "${column}" = $1`, [wanted]);
  return taken.length ? wanted.replace(/^([^@]+)/, `$1-${tag}`) : wanted;
}

/** Signs a person up, gives them a readable email, username, time zone and role; returns their id and session. */
async function person(browser: Browser, name: string, local: string, role: "admin" | "user", tag: string) {
  const context = await browser.newContext({ timezoneId: TZ, locale: "en-US" });
  const page = await context.newPage();
  const signedUp = await signUpVerified(page, name, local);
  const email = await free("user", "email", `${local}@example.com`, tag);
  const username = await free("user", "username", local, tag);
  await sql(`UPDATE "user" SET email = $1, username = $2, time_zone = $3, role = $4 WHERE email = $5`, [email, username, TZ, role, signedUp]);
  const [row] = await sql<{ id: string }>(`SELECT id FROM "user" WHERE email = $1`, [email]);
  const state = await context.storageState();
  await context.close();
  return { id: row.id, email, username, state };
}

/** People who never sign in: team members to fill the tables. */
async function quietPerson(name: string, local: string, tag: string) {
  const userId = id();
  const email = await free("user", "email", `${local}@example.com`, tag);
  await sql(`INSERT INTO "user" (id, name, email, email_verified, time_zone) VALUES ($1, $2, $3, true, $4)`, [userId, name, email, TZ]);
  return userId;
}

async function seed(browser: Browser): Promise<World> {
  const tag = Date.now().toString(36);
  const admin = await person(browser, "Dana Ortiz", "dana", "admin", tag);
  const manager = await person(browser, "Luis Vega", "luis", "user", tag);
  const member = await person(browser, "Ana Ruiz", "ana", "user", tag);
  const sam = await quietPerson("Sam Lee", "sam", tag);
  const ines = await quietPerson("Ines Mora", "ines", tag);
  const tom = await quietPerson("Tom Ford", "tom", tag);

  // Two teams; the admin is in neither (an admin runs a team without joining it).
  const team = id();
  const otherTeam = id();
  const teamSlug = await free("team", "slug", "customer-success", tag);
  await sql(`INSERT INTO team (id, name, slug, booking_limits) VALUES ($1, 'Customer Success', $2, '{"day":4,"week":15}'), ($3, 'Sales', $4, '{}')`, [
    team,
    teamSlug,
    otherTeam,
    await free("team", "slug", "sales", tag),
  ]);
  const withRole = await hasColumn("membership", "role");
  const join = async (teamId: string, userId: string, isManager: boolean) =>
    withRole
      ? sql(`INSERT INTO membership (team_id, user_id, is_manager, role) VALUES ($1, $2, $3, 'member')`, [teamId, userId, isManager])
      : sql(`INSERT INTO membership (team_id, user_id, is_manager) VALUES ($1, $2, $3)`, [teamId, userId, isManager]);
  await join(team, manager.id, true);
  await join(team, member.id, false);
  await join(team, sam, false);
  await join(team, ines, false);
  await join(otherTeam, ines, true);
  await join(otherTeam, tom, false);

  // An email invitation to Sales for the member: the card on their Home.
  const invitationRole = await hasColumn("team_invitation", "role");
  await sql(
    `INSERT INTO team_invitation (id, team_id, email, invited_by, expires_at${invitationRole ? ", role" : ""}) VALUES ($1, $2, $3, $4, now() + interval '14 days'${invitationRole ? ", 'member'" : ""})`,
    [id(), otherTeam, member.email, admin.id],
  );

  // Event types: the manager's own, and two of the team's with the manager and the member as hosts.
  const intro = id();
  const consult = id();
  const teamType = id();
  const demo = id();
  await sql(
    `INSERT INTO event_type (id, owner_user_id, title, slug, duration_minutes, description, requires_confirmation) VALUES
      ($1, $3, 'Intro call', 'intro', 15, 'A quick hello to see whether we are a good fit.', false),
      ($2, $3, 'Consultation', 'consultation', 60, 'A deep dive into your workflow.', true)`,
    [intro, consult, manager.id],
  );
  await sql(
    `INSERT INTO event_type (id, owner_user_id, team_id, scheduling_type, title, slug, duration_minutes, description, requires_confirmation) VALUES
      ($1, $3, $4, 'round_robin', 'Onboarding', 'onboarding', 45, 'Set up your account with one of us.', true),
      ($2, $3, $4, 'collective', 'Quarterly review', 'quarterly-review', 60, null, false)`,
    [teamType, demo, admin.id, team],
  );
  await sql(`INSERT INTO event_type_host (event_type_id, user_id) VALUES ($1, $3), ($1, $4), ($2, $3), ($2, $4), ($2, $5)`, [
    teamType,
    demo,
    manager.id,
    member.id,
    sam,
  ]);

  // The manager's bookings: upcoming, one awaiting confirmation, past and cancelled.
  const now = Date.now();
  const at = (days: number, hour: number) => {
    const d = new Date(now + days * DAY);
    d.setUTCHours(hour - 1, 0, 0, 0); // Berlin is UTC+1 in winter
    return d;
  };
  type B = { type: string; title: string; who: string; start: Date; minutes: number; status: string; host: string };
  const bookings: B[] = [
    { type: intro, title: "Intro call", who: "Maya Chen", start: at(1, 10), minutes: 15, status: "accepted", host: manager.id },
    { type: teamType, title: "Onboarding", who: "Jonas Weber", start: at(1, 14), minutes: 45, status: "pending", host: manager.id },
    { type: consult, title: "Consultation", who: "Priya Nair", start: at(2, 9), minutes: 60, status: "accepted", host: manager.id },
    { type: teamType, title: "Onboarding", who: "Selin Aydin", start: at(3, 11), minutes: 45, status: "accepted", host: manager.id },
    { type: intro, title: "Intro call", who: "Noah Kim", start: at(4, 15), minutes: 15, status: "accepted", host: manager.id },
    { type: teamType, title: "Onboarding", who: "Lena Fischer", start: at(2, 16), minutes: 45, status: "accepted", host: member.id },
    { type: intro, title: "Intro call", who: "Ella Park", start: at(-2, 10), minutes: 15, status: "accepted", host: manager.id },
    { type: consult, title: "Consultation", who: "Omar Haddad", start: at(-5, 13), minutes: 60, status: "accepted", host: manager.id },
    { type: intro, title: "Intro call", who: "Zoe Martin", start: at(5, 9), minutes: 15, status: "cancelled", host: manager.id },
  ];
  for (const b of bookings) {
    const bookingId = id();
    const end = new Date(b.start.getTime() + b.minutes * 60_000);
    await sql(
      `INSERT INTO booking (id, uid, manage_token_hash, ical_uid, event_type_id, organizer_id, status, title, start_at, end_at, time_zone, location_kind, cancelled_at, cancelled_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'jitsi', $12, $13)`,
      [bookingId, id(), id(), `${id()}@meetpad`, b.type, b.host, b.status, `${b.title} with ${b.who}`, b.start, end, TZ,
        b.status === "cancelled" ? new Date(now - DAY) : null, b.status === "cancelled" ? "attendee" : null],
    );
    await sql(`INSERT INTO attendee (id, booking_id, name, email, time_zone) VALUES ($1, $2, $3, $4, $5)`, [
      id(), bookingId, b.who, `${b.who.toLowerCase().replace(/\W+/g, ".")}@example.com`, TZ,
    ]);
    await sql(`INSERT INTO booking_host (booking_id, user_id, blocked_start, blocked_end, active) VALUES ($1, $2, $3, $4, $5)`, [
      bookingId, b.host, b.start, end, b.status !== "cancelled",
    ]);
  }

  // A team schedule.
  const teamSchedule = id();
  await sql(`INSERT INTO schedule (id, team_id, name, time_zone) VALUES ($1, $2, 'Support rota', $3)`, [teamSchedule, team, TZ]);
  for (const weekday of [1, 2, 3, 4, 5]) {
    await sql(`INSERT INTO schedule_rule (id, schedule_id, weekday, start_time, end_time) VALUES ($1, $2, $3, '08:00', $4)`, [
      id(), teamSchedule, weekday, weekday === 5 ? "14:00" : "18:00",
    ]);
  }

  // Attributes with options, and the members' values.
  const attribute = id();
  const languages = id();
  const level = id();
  await sql(`INSERT INTO attribute (id, team_id, name, slug, type, position) VALUES
    ($1, $4, 'Region', 'region', 'single_select', 0), ($2, $4, 'Languages', 'languages', 'multi_select', 1), ($3, $4, 'Seniority', 'seniority', 'number', 2)`,
  [attribute, languages, level, team]);
  const options: Record<string, string> = {};
  for (const [attr, values] of [[attribute, ["Americas", "Europe", "Asia Pacific"]], [languages, ["English", "German", "Spanish"]]] as const) {
    for (const [position, value] of values.entries()) {
      options[value] = id();
      await sql(`INSERT INTO attribute_option (id, attribute_id, value, position) VALUES ($1, $2, $3, $4)`, [options[value], attr, value, position]);
    }
  }
  const value = (userId: string, attr: string, option: string | null, text: string | null = null) =>
    sql(`INSERT INTO member_attribute (id, team_id, user_id, attribute_id, option_id, value) VALUES ($1, $2, $3, $4, $5, $6)`, [
      id(), team, userId, attr, option, text,
    ]);
  await value(manager.id, attribute, options.Europe);
  await value(manager.id, languages, options.English);
  await value(manager.id, languages, options.Spanish);
  await value(manager.id, level, null, "3");
  await value(member.id, attribute, options.Americas);
  await value(member.id, languages, options.English);
  await value(sam, attribute, options["Asia Pacific"]);

  // A team routing form, and a personal one for the manager.
  const form = id();
  const fields = JSON.stringify([
    { key: "need", label: "What do you need?", type: "radio", required: true, options: ["Setup", "Billing", "Other"] },
    { key: "size", label: "Team size", type: "number", required: true, options: [] },
    { key: "notes", label: "Anything else?", type: "text", required: false, options: [] },
  ]);
  const rules = JSON.stringify([
    { id: "r1", match: "all", conditions: [{ field: "need", operator: "equals", value: ["Setup"] }], action: { kind: "event_type", eventTypeId: teamType } },
    { id: "r2", match: "any", conditions: [{ field: "need", operator: "in", value: ["Billing", "Other"] }], action: { kind: "message", message: "Thanks, we will write to you within a day." } },
  ]);
  const fallback = JSON.stringify({ kind: "external_url", url: "https://example.com/contact" });
  await sql(`INSERT INTO routing_form (id, owner_user_id, team_id, name, description, fields, rules, fallback) VALUES ($1, $2, $3, 'Support intake', 'Sends new customers to the right call.', $4, $5, $6)`, [
    form, manager.id, team, fields, rules, fallback,
  ]);
  await sql(`INSERT INTO routing_form (id, owner_user_id, name, fields, rules, fallback) VALUES ($1, $2, 'Project intake', $3, '[]', $4)`, [
    id(), manager.id, fields, fallback,
  ]);
  for (const [hours, need, ruleId] of [[2, "Setup", "r1"], [7, "Billing", "r2"], [26, "Other", "r2"]] as const) {
    await sql(`INSERT INTO routing_form_response (id, form_id, answers, trace, matched_rule_id, action, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
      id(), form, JSON.stringify({ need, size: 4, notes: "" }), JSON.stringify([{ ruleId, matched: true }]), ruleId,
      JSON.stringify(ruleId === "r1" ? { kind: "event_type", eventTypeId: teamType } : { kind: "message", message: "Thanks" }), new Date(now - hours * HOUR),
    ]);
  }

  // Webhooks of each scope, with a delivery log on the organization-wide one. Nothing is sent:
  // the secret is a placeholder and no booking is made through the app.
  const orgHook = id();
  await sql(`INSERT INTO webhook (id, owner_user_id, instance_wide, url, encrypted_secret, triggers) VALUES ($1, $2, true, 'https://crm.example.com/hooks/meetpad', 'placeholder', '{BOOKING_CREATED,BOOKING_CANCELLED,BOOKING_RESCHEDULED}')`, [orgHook, admin.id]);
  await sql(`INSERT INTO webhook (id, owner_user_id, team_id, url, encrypted_secret, triggers) VALUES ($1, $2, $3, 'https://support.example.com/intake', 'placeholder', '{BOOKING_CREATED}')`, [id(), admin.id, team]);
  await sql(`INSERT INTO webhook (id, owner_user_id, url, encrypted_secret, triggers, active) VALUES ($1, $2, 'https://hooks.example.org/ana', 'placeholder', '{BOOKING_CREATED,BOOKING_CANCELLED}', false)`, [id(), member.id]);
  await sql(`INSERT INTO webhook (id, owner_user_id, event_type_id, url, encrypted_secret, triggers) VALUES ($1, $2, $3, 'https://sheets.example.net/intro', 'placeholder', '{BOOKING_CREATED}')`, [id(), admin.id, intro]);
  await sql(`INSERT INTO webhook_delivery (id, webhook_id, trigger, payload, status, attempts, response_status, latency_ms, created_at) VALUES
    ($1, $3, 'BOOKING_CREATED', '{}', 'success', 1, 200, 180, $4), ($2, $3, 'BOOKING_CANCELLED', '{}', 'failed', 3, 500, 2100, $5)`,
  [id(), id(), orgHook, new Date(now - HOUR), new Date(now - 3 * HOUR)]);

  // Two installed apps with use and writes.
  const app = id();
  await sql(`INSERT INTO app (id, name, secret_hash, scopes, created_by, created_at) VALUES
    ($1, 'Helpdesk sync', $3, '{bookings:read,bookings:write,event_types:read}', $5, $6), ($2, 'Reporting', $4, '{bookings:read}', $5, $7)`,
  [app, id(), id(), id(), admin.id, new Date(now - 20 * DAY), new Date(now - 3 * DAY)]);
  await sql(`INSERT INTO app_usage (app_id, user_id, last_used_at) VALUES ($1, $2, $4), ($1, $3, $5)`, [app, manager.id, member.id, new Date(now - 12 * 60_000), new Date(now - 2 * DAY)]);
  for (const [minutes, method, route, status] of [[12, "POST", "/api/v1/bookings", 201], [95, "PATCH", "/api/v1/bookings/bkg_1", 200], [300, "POST", "/api/v1/bookings", 409]] as const) {
    await sql(`INSERT INTO app_request (id, app_id, user_id, method, path, status, at) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
      id(), app, manager.id, method, route, status, new Date(now - minutes * 60_000),
    ]);
  }

  // An invite link to Sales, made through the Invite sheet so its token is a real one.
  const adminContext = await browser.newContext({ storageState: admin.state, timezoneId: TZ });
  const page = await adminContext.newPage();
  await page.goto(`/teams/${otherTeam}?tab=members&sheet=invite&how=link`);
  await waitForHydration(page);
  await page.locator("[data-shell=sheet]").getByRole("button", { name: /^Create link/ }).click();
  const link = page.locator('main span[title*="/join/"]').first();
  await expect(link).toBeVisible();
  const joinPath = new URL((await link.getAttribute("title")) ?? "").pathname;
  await adminContext.close();

  return {
    state: { admin: admin.state, manager: manager.state, member: member.state, booker: undefined },
    usernames: { manager: manager.username, member: member.username },
    teamSlug,
    intro,
    ids: { admin: admin.id, manager: manager.id, member: member.id },
    team,
    otherTeam,
    teamType,
    form,
    teamSchedule,
    attribute,
    app,
    joinPath,
  };
}

type Screen = {
  name: string;
  as: Persona;
  path: (w: World) => string;
  /** Open the panel drawer where the panel is not shown beside the page. */
  menu?: boolean;
  /** Only at these widths. */
  widths?: readonly number[];
  open?: (page: Page, w: World) => Promise<void>;
};

const SCREENS: Screen[] = [
  // The fourteen screens of the compare.
  { name: "member-home", as: "member", path: () => "/home" },
  { name: "admin-menu", as: "admin", path: () => "/home", menu: true },
  { name: "bookings-upcoming", as: "manager", path: () => "/bookings" },
  { name: "bookings-unconfirmed-chip", as: "manager", path: (w) => `/bookings?tab=unconfirmed&eventType=${w.teamType}` },
  { name: "event-types", as: "manager", path: () => "/event-types" },
  { name: "admin-teams", as: "admin", path: () => "/teams" },
  { name: "team-members-admin", as: "admin", path: (w) => `/teams/${w.team}?tab=members` },
  { name: "team-settings-manager", as: "manager", path: (w) => `/teams/${w.team}?tab=settings` },
  { name: "integrations-webhooks", as: "admin", path: () => "/settings/integrations?tab=webhooks" },
  { name: "integrations-apps", as: "admin", path: () => "/settings/integrations?tab=apps" },
  { name: "webhook-new", as: "admin", path: () => "/settings/integrations/webhooks/new" },
  { name: "app-page", as: "admin", path: (w) => `/settings/integrations/apps/${w.app}` },
  { name: "settings-apps-member", as: "member", path: () => "/settings/integrations" },
  { name: "join", as: "member", path: (w) => w.joinPath },
  // The rest of the organization's places, for the information architecture check.
  { name: "member-menu", as: "member", path: () => "/home", menu: true, widths: [390, 768] },
  { name: "manager-menu", as: "manager", path: (w) => `/teams/${w.team}`, menu: true },
  { name: "event-types-member", as: "member", path: () => "/event-types" },
  { name: "team-event-types-admin", as: "admin", path: (w) => `/teams/${w.team}` },
  { name: "team-schedules-admin", as: "admin", path: (w) => `/teams/${w.team}?tab=schedules` },
  { name: "team-forms-admin", as: "admin", path: (w) => `/teams/${w.team}?tab=routing-forms` },
  { name: "team-attributes-admin", as: "admin", path: (w) => `/teams/${w.team}?tab=attributes` },
  { name: "team-settings-admin", as: "admin", path: (w) => `/teams/${w.team}?tab=settings` },
  { name: "attribute-page", as: "admin", path: (w) => `/teams/${w.team}/attributes/${w.attribute}` },
  { name: "team-form", as: "admin", path: (w) => `/teams/${w.team}/routing-forms/${w.form}` },
  { name: "team-schedule", as: "admin", path: (w) => `/teams/${w.team}/schedules/${w.teamSchedule}` },
  { name: "routing-forms-manager", as: "manager", path: () => "/routing-forms" },
  { name: "bookings-team", as: "admin", path: (w) => `/bookings?team=${w.team}` },
  { name: "admin-users", as: "admin", path: () => "/settings/users" },
  { name: "admin-user-teams", as: "admin", path: (w) => `/settings/users/${w.ids.manager}` },
];

/** Opens the top bar's ⋮. */
async function barMenu(page: Page) {
  await page.locator("[data-shell=top-bar]").getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
}

/**
 * The information architecture set (COMPARE_SET=ia): every main screen for each role it differs
 * for, signed-out booker included. Named `<role>-<screen>`.
 */
const IA_SCREENS: Screen[] = [
  // Signed out: the public pages a booker sees, and the way in.
  { name: "booker-landing", as: "booker", path: () => "/" },
  { name: "booker-login", as: "booker", path: () => "/login" },
  { name: "booker-signup", as: "booker", path: () => "/signup" },
  { name: "booker-profile", as: "booker", path: (w) => `/${w.usernames.manager}` },
  { name: "booker-event", as: "booker", path: (w) => `/${w.usernames.manager}/intro` },
  { name: "booker-team", as: "booker", path: (w) => `/team/${w.teamSlug}` },
  // Member.
  { name: "member-home", as: "member", path: () => "/home" },
  { name: "member-menu", as: "member", path: () => "/home", menu: true, widths: [390] },
  { name: "member-bookings", as: "member", path: () => "/bookings" },
  { name: "member-event-types", as: "member", path: () => "/event-types" },
  { name: "member-routing-forms", as: "member", path: () => "/routing-forms" },
  { name: "member-availability", as: "member", path: () => "/availability" },
  { name: "member-troubleshooter", as: "member", path: () => "/availability/troubleshoot" },
  { name: "member-calendars", as: "member", path: () => "/calendars" },
  { name: "member-settings", as: "member", path: () => "/settings" },
  { name: "member-settings-preferences", as: "member", path: () => "/settings/preferences" },
  { name: "member-settings-security", as: "member", path: () => "/settings/security" },
  { name: "member-settings-integrations", as: "member", path: () => "/settings/integrations" },
  { name: "member-settings-help", as: "member", path: () => "/settings/help" },
  // Manager: a member who runs a team.
  { name: "manager-home", as: "manager", path: () => "/home" },
  { name: "manager-menu", as: "manager", path: () => "/home", menu: true, widths: [390] },
  { name: "manager-bookings", as: "manager", path: () => "/bookings" },
  { name: "manager-event-types", as: "manager", path: () => "/event-types" },
  { name: "manager-event-type", as: "manager", path: (w) => `/event-types/${w.intro}` },
  { name: "manager-teams", as: "manager", path: () => "/teams" },
  { name: "manager-team", as: "manager", path: (w) => `/teams/${w.team}` },
  { name: "manager-team-menu", as: "manager", path: (w) => `/teams/${w.team}`, open: barMenu },
  { name: "manager-team-members", as: "manager", path: (w) => `/teams/${w.team}?tab=members` },
  { name: "manager-team-settings", as: "manager", path: (w) => `/teams/${w.team}?tab=settings` },
  { name: "manager-team-schedule", as: "manager", path: (w) => `/teams/${w.team}/schedules/${w.teamSchedule}` },
  // Admin.
  { name: "admin-home", as: "admin", path: () => "/home" },
  { name: "admin-menu", as: "admin", path: () => "/home", menu: true, widths: [390] },
  { name: "admin-teams", as: "admin", path: () => "/teams" },
  { name: "admin-team", as: "admin", path: (w) => `/teams/${w.team}` },
  { name: "admin-team-members", as: "admin", path: (w) => `/teams/${w.team}?tab=members` },
  { name: "admin-team-settings", as: "admin", path: (w) => `/teams/${w.team}?tab=settings` },
  { name: "admin-users", as: "admin", path: () => "/settings/users" },
  { name: "admin-user", as: "admin", path: (w) => `/settings/users/${w.ids.manager}` },
  { name: "admin-general", as: "admin", path: () => "/settings/general" },
  { name: "admin-access", as: "admin", path: () => "/settings/access" },
  { name: "admin-branding", as: "admin", path: () => "/settings/branding" },
  { name: "admin-integrations", as: "admin", path: () => "/settings/integrations" },
  { name: "admin-calendars", as: "admin", path: () => "/calendars" },
  { name: "admin-settings", as: "admin", path: () => "/settings" },
];

/** Signs the admin in as the member (who allowed changes), so the screen shows the banner. */
async function signInAsMember(page: Page) {
  await barMenu(page);
  await page.getByRole("menuitem", { name: /^Sign in as / }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Checking a booking");
  await dialog.getByRole("button", { name: /^Sign in as / }).click();
  await expect(page.getByText(/You’re signed in as/)).toBeVisible();
  await page.waitForLoadState("networkidle");
}

/**
 * The administration and security set (COMPARE_SET=admin): the audit log, Access with single
 * sign-on and the blocklist, the member page's menu with Sign in as, the impersonation banner,
 * the member's consent and the organization's calendar delegations.
 */
const ADMIN_SCREENS: Screen[] = [
  { name: "admin-audit-log", as: "admin", path: () => "/settings/audit-log" },
  { name: "admin-access", as: "admin", path: () => "/settings/access" },
  { name: "admin-user-menu", as: "admin", path: (w) => `/settings/users/${w.ids.member}`, open: barMenu },
  { name: "admin-impersonating", as: "admin", path: (w) => `/settings/users/${w.ids.member}`, open: signInAsMember, widths: [390, 1440] },
  { name: "member-security", as: "member", path: () => "/settings/security" },
  { name: "admin-delegation", as: "admin", path: () => "/settings/integrations?tab=calendars" },
];

async function shoot(browser: Browser, screen: Screen) {
  for (const size of WIDTHS) {
    if (screen.widths && !screen.widths.includes(size.width)) continue;
    const phone = size.width < 600;
    for (const colorScheme of SCHEMES) {
      const context = await browser.newContext({
        viewport: size,
        deviceScaleFactor: phone ? 2 : 1,
        isMobile: phone,
        hasTouch: phone,
        colorScheme,
        timezoneId: TZ,
        locale: "en-US",
        storageState: world.state[screen.as],
      });
      const page = await context.newPage();
      try {
        const response = await page.goto(screen.path(world));
        expect(response?.status(), `${screen.name} answers`).toBeLessThan(400);
        await page.waitForLoadState("networkidle");
        if (screen.menu && size.width < WIDE) {
          await page.getByRole("button", { name: "Open menu" }).click();
          await expect(page.getByRole("dialog")).toBeVisible();
        }
        await screen.open?.(page, world);
        // The development overlay and the text caret are not part of the design.
        await page.addStyleTag({ content: "nextjs-portal{display:none!important} *{caret-color:transparent!important}" });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity));
        await page.screenshot({ path: path.join(OUT, `${screen.name}-${size.width}-${colorScheme}.png`), animations: "disabled" });
      } finally {
        await context.close();
      }
    }
  }
}

test("seed the organization", async ({ browser }) => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  world = await seed(browser);
});

test("administration extras", async () => {
  test.skip(process.env.COMPARE_SET !== "admin");
  await sql(`UPDATE "user" SET impersonation_consent = 'write' WHERE id = $1`, [world.ids.member]);
  await sql(
    `INSERT INTO blocklist_entry (id, kind, value, reason, created_by) VALUES ($1, 'domain', 'spam.example', 'Repeated fake bookings', $3), ($2, 'email', 'no-show@example.net', NULL, $3) ON CONFLICT DO NOTHING`,
    [randomUUID(), randomUUID(), world.ids.admin],
  );
});

const SETS: Record<string, Screen[]> = { ia: IA_SCREENS, admin: ADMIN_SCREENS };
for (const screen of SETS[process.env.COMPARE_SET ?? ""] ?? SCREENS) {
  test(`screen ${screen.name}`, async ({ browser }) => {
    test.setTimeout(240_000); // a development server compiles each page on first use
    await shoot(browser, screen);
  });
}
