/**
 * Adds the places the base demo seed lacks, for the design screenshots: a routing form with
 * responses, a webhook with two deliveries, a broken calendar connection, a second schedule and a
 * pending team invitation. Run after seed.ts, for the same account:
 *   npx tsx --env-file=.env scripts/screenshots/design-seed.ts <email>
 * Idempotent: it removes what a previous run made first. Local development databases only.
 */
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { connectedCalendar, credential, eventType, routingForm, routingFormResponse, schedule, team, teamInvitation, user, webhook, webhookDelivery } from "@/db/schema";
import { routingFormSchema } from "@/features/routing-forms/schemas";
import { createForm } from "@/features/routing-forms/server/service";
import { createSchedule } from "@/features/schedules/server/service";
import { createTeam } from "@/features/teams/server/service";
import { newId } from "@/lib/ids";

const HOUR = 3_600_000;
const FORM_NAME = "Project intake";
const HOOK_URL = "https://example.com/hooks/librecal";
const CALENDAR_LABEL = "Design seed feed";
const SCHEDULE_NAME = "Support hours";
const TEAMMATE = "demo-teammate-olga";
const INVITING_TEAM = "Harbor Collective";

async function main(): Promise<void> {
  const email = process.argv[2];
  if (!email) throw new Error("usage: design-seed.ts <email>");
  const db = getDb();
  const [host] = await db.select().from(user).where(eq(user.email, email));
  if (!host) throw new Error(`No account for ${email}`);
  const [teammate] = await db.select({ id: user.id }).from(user).where(eq(user.id, TEAMMATE));
  if (!teammate) throw new Error("Run seed.ts first: the demo teammates are missing");
  const slug = `harbor-${host.username ?? "demo"}`;

  // Remove a previous run's rows (responses, deliveries and calendars go with their parents).
  await db.delete(routingForm).where(and(eq(routingForm.ownerUserId, host.id), eq(routingForm.name, FORM_NAME)));
  await db.delete(webhook).where(and(eq(webhook.ownerUserId, host.id), eq(webhook.url, HOOK_URL)));
  await db.delete(credential).where(and(eq(credential.userId, host.id), eq(credential.label, CALENDAR_LABEL)));
  await db.delete(schedule).where(and(eq(schedule.userId, host.id), eq(schedule.name, SCHEDULE_NAME)));
  await db.delete(team).where(eq(team.slug, slug));

  const [target] = await db.select({ id: eventType.id }).from(eventType).where(and(eq(eventType.ownerUserId, host.id), eq(eventType.slug, "demo")));
  if (!target) throw new Error("Run seed.ts first: the demo event type is missing");

  // A routing form: three questions, two rules and a fallback, with three responses.
  const form = routingFormSchema.parse({
    name: FORM_NAME,
    description: "Qualifies new projects and sends people to the right call.",
    fields: [
      { key: "need", label: "What do you need?", type: "radio", required: true, options: ["Migration", "Support", "Other"] },
      { key: "size", label: "Team size", type: "number", required: true },
      { key: "notes", label: "Anything else?", type: "text", required: false },
    ],
    rules: [
      { id: "r1", match: "all", conditions: [{ field: "need", operator: "equals", value: ["Migration"] }, { field: "size", operator: "gt", value: ["10"] }], action: { kind: "event_type", eventTypeId: target.id } },
      { id: "r2", match: "any", conditions: [{ field: "need", operator: "in", value: ["Support", "Other"] }], action: { kind: "message", message: "Thanks, we will write to you within a day." } },
    ],
    fallback: { kind: "external_url", url: "https://example.com/contact" },
  });
  const formId = await createForm(db, { id: host.id, role: "user" }, null, form);
  const now = Date.now();
  await db.insert(routingFormResponse).values([
    { id: newId(), formId, answers: { need: "Migration", size: 14, notes: "" }, trace: [{ ruleId: "r1", matched: true }], matchedRuleId: "r1", action: form.rules[0].action, createdAt: new Date(now - 2 * HOUR) },
    { id: newId(), formId, answers: { need: "Support", size: 3, notes: "Billing question" }, trace: [{ ruleId: "r1", matched: false }, { ruleId: "r2", matched: true }], matchedRuleId: "r2", action: form.rules[1].action, createdAt: new Date(now - 7 * HOUR) },
    { id: newId(), formId, answers: { need: "Other", size: 1, notes: "" }, trace: [{ ruleId: "r1", matched: false }, { ruleId: "r2", matched: true }], matchedRuleId: "r2", action: form.rules[1].action, createdAt: new Date(now - 26 * HOUR) },
  ]);

  // A webhook with two deliveries, one that worked and one that failed. The secret is a
  // placeholder: nothing here sends a request, and rolling the secret replaces it.
  const webhookId = newId();
  await db.insert(webhook).values({ id: webhookId, ownerUserId: host.id, url: HOOK_URL, encryptedSecret: "design-seed", triggers: ["BOOKING_CREATED", "BOOKING_REQUESTED"] });
  await db.insert(webhookDelivery).values([
    { id: newId(), webhookId, trigger: "BOOKING_CREATED", payload: {}, status: "success", attempts: 1, responseStatus: 200, latencyMs: 180, createdAt: new Date(now - HOUR) },
    { id: newId(), webhookId, trigger: "BOOKING_REQUESTED", payload: {}, status: "failed", attempts: 3, responseStatus: 500, latencyMs: 2100, error: "HTTP 500", createdAt: new Date(now - 2 * HOUR) },
  ]);

  // A calendar feed whose credential is marked broken (the attention banner and the panel dot).
  // Inserted as rows and never fetched.
  const credentialId = newId();
  await db.insert(credential).values({ id: credentialId, userId: host.id, provider: "ics_feed", label: CALENDAR_LABEL, encryptedPayload: "design-seed", invalidAt: new Date(now - HOUR), lastError: "The feed stopped answering." });
  await db.insert(connectedCalendar).values({ id: newId(), credentialId, userId: host.id, externalId: "design-seed-feed", name: "Team offsite", readOnly: true, checkConflicts: false });

  await createSchedule(db, host.id, { name: SCHEDULE_NAME, timeZone: host.timeZone, rules: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: "08:00", end: "20:00" })), overrides: [] });

  // A pending invitation from a team the host does not belong to.
  const teamId = await createTeam(db, teammate.id, { name: INVITING_TEAM, slug, logoUrl: null, brandColor: null });
  await db.insert(teamInvitation).values({ id: newId(), teamId, email: email.toLowerCase(), role: "member", invitedBy: teammate.id, expiresAt: new Date(now + 14 * 24 * HOUR) });
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
