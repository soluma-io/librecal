import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import type { Database, DbOrTx } from "@/db/client";
import { eventType, team, user, webhook } from "@/db/schema";
import { type AuditAction, recordAudit } from "@/features/audit/server/record";
import { sourceFields, teamAuditSource } from "@/features/audit/server/source";
import { personalOf } from "@/features/event-types/server/service";
import { changedKeys } from "@/features/teams/server/audit";
import { isAdmin, type TeamActor } from "@/features/teams/server/actor";
import type { Cipher } from "@/lib/crypto/encryption";
import { newId } from "@/lib/ids";
import { deliveryOptionsSchema, headerNamesIn, sealHeaders, setDeliveryOptionsIn, type DeliveryOptionsInput } from "./options";
import {
  countIn,
  deleteIn,
  findIn,
  generateWebhookSecret,
  inScope,
  listDeliveriesIn,
  listIn,
  resetDeliveryIn,
  rollSecretIn,
  sealSecret,
  triggersSchema,
  updateIn,
  type DeliverySummary,
  type WebhookFilter,
  type WebhookPatch,
  type WebhookScope,
  type WebhookSummary,
  type WebhookTarget,
} from "./scoped";
import { WebhookError } from "./errors";

/**
 * Webhook subscriptions and their delivery log (API-001, API-003). Webhooks are an organization
 * integration: only an admin sees and changes them, never an admin acting through an app. A
 * webhook covers the whole organization, a team, one event type, or one person's bookings.
 *
 * The `admin*` functions are the service: each checks its actor first. The owner-scoped helpers at
 * the end (`createWebhook`, `listWebhooks`, …) act on one person's webhooks without any access
 * check; no page, action or API route calls them.
 */

export { WebhookError, type WebhookErrorCode } from "./errors";
export {
  generateWebhookSecret,
  openSecret,
  parseWebhookFilter,
  parseWebhookTarget,
  RECENT_DELIVERIES,
  scopeToken,
  sealSecret,
  triggersSchema,
  type DeliverySummary,
  type WebhookFilter,
  type WebhookPatch,
  type WebhookScopeInfo,
  type WebhookScopeKind,
  type WebhookSummary,
  type WebhookTarget,
} from "./scoped";

/** Webhooks per scope target (the organization, one team, one person or one event type). */
export const MAX_WEBHOOKS_PER_SCOPE = 25;

const ALL: WebhookScope = { kind: "all" };
const id64 = z.string().min(1).max(64);

export const webhookTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("organization") }),
  z.object({ kind: z.literal("team"), teamId: id64 }),
  z.object({ kind: z.literal("person"), userId: id64 }),
  z.object({ kind: z.literal("eventType"), eventTypeId: id64 }),
]);

const urlSchema = z.string().trim().url("Enter a valid URL").max(2048);

export const adminWebhookInputSchema = z.object({
  url: urlSchema,
  triggers: triggersSchema,
  scope: webhookTargetSchema,
  active: z.boolean().default(true),
  headers: deliveryOptionsSchema.shape.headers.optional(),
  payloadTemplate: deliveryOptionsSchema.shape.payloadTemplate.optional(),
});

/** What creating a webhook takes; `active` defaults to on, headers and template to none. */
export type AdminWebhookInput = z.input<typeof adminWebhookInputSchema>;

const adminWebhookPatchSchema = adminWebhookInputSchema.partial().extend({ active: z.boolean().optional() });

/** A change to a webhook: only the keys sent change; `null` clears the headers or the template. */
export type AdminWebhookPatch = z.input<typeof adminWebhookPatchSchema>;

/** One webhook for its own page: the list row plus its header names (never their values). */
export type AdminWebhook = WebhookSummary & { headerNames: string[] };

export type WebhookScopeChoices = {
  teams: { id: string; name: string }[];
  people: { id: string; name: string; email: string }[];
  eventTypes: { id: string; title: string; teamId: string | null; teamName: string | null; ownerName: string }[];
};

/** Admins only, and never through an app. */
function requireAdmin(actor: TeamActor): void {
  if (!isAdmin(actor)) throw new WebhookError("FORBIDDEN");
}

/** Only the origin of a webhook's URL goes to the audit log: paths and queries may carry tokens. */
function urlOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** ADM-010: one audit event about a webhook, in the transaction of the change. Never secrets or header values. */
async function recordWebhookEvent(db: DbOrTx, actor: TeamActor, action: AuditAction, hook: { id: string; url: string }, data: Record<string, unknown>): Promise<void> {
  const source = teamAuditSource(actor);
  await recordAudit(db, { action, ...sourceFields(source), target: { type: "webhook", id: hook.id, label: urlOrigin(hook.url) }, data });
}

const SCOPE_COLUMNS = new Set(["instanceWide", "teamId", "eventTypeId", "ownerUserId"]);

/** The names of the settings a patch changes, for the audit log: scope columns count as `scope`, sealed headers as `headers`. */
function changedWebhookKeys(before: typeof webhook.$inferSelect, set: Partial<typeof webhook.$inferInsert>): string[] {
  const { customHeadersSealed, ...rest } = set;
  const keys = changedKeys(before, rest).map((key) => (SCOPE_COLUMNS.has(key) ? "scope" : key));
  // A sealed value differs on every write, so headers count when they were set or cleared.
  if (customHeadersSealed !== undefined && (customHeadersSealed !== null || before.customHeadersSealed !== null)) keys.push("headers");
  return [...new Set(keys)];
}

type ScopeColumns = { instanceWide: boolean; teamId: string | null; eventTypeId: string | null; ownerUserId: string };

/**
 * The stored columns of a target. A person-scope webhook is owned by that person and an event-type
 * one by the event type's owner, so each goes when its subject goes; an organization or team
 * webhook is recorded against the admin who set it (account deletion hands those on).
 */
async function columnsFor(db: Database, actor: TeamActor, target: WebhookTarget): Promise<ScopeColumns> {
  const none = { instanceWide: false, teamId: null, eventTypeId: null };
  switch (target.kind) {
    case "organization":
      return { ...none, instanceWide: true, ownerUserId: actor.id };
    case "team": {
      const [row] = await db.select({ id: team.id }).from(team).where(eq(team.id, target.teamId));
      if (!row) throw new WebhookError("SCOPE_NOT_FOUND");
      return { ...none, teamId: row.id, ownerUserId: actor.id };
    }
    case "person": {
      const [row] = await db.select({ id: user.id }).from(user).where(eq(user.id, target.userId));
      if (!row) throw new WebhookError("SCOPE_NOT_FOUND");
      return { ...none, ownerUserId: row.id };
    }
    case "eventType": {
      const [row] = await db.select({ id: eventType.id, ownerUserId: eventType.ownerUserId }).from(eventType).where(eq(eventType.id, target.eventTypeId));
      if (!row) throw new WebhookError("SCOPE_NOT_FOUND");
      return { ...none, eventTypeId: row.id, ownerUserId: row.ownerUserId };
    }
  }
}

const filterOf = (target: WebhookTarget): WebhookFilter => {
  switch (target.kind) {
    case "organization":
      return { kind: "organization" };
    case "team":
      return { kind: "team", id: target.teamId };
    case "person":
      return { kind: "person", id: target.userId };
    case "eventType":
      return { kind: "eventType", id: target.eventTypeId };
  }
};

async function assertRoom(db: Database, target: WebhookTarget, exceptId?: string): Promise<void> {
  const where = and(inScope({ kind: "filter", filter: filterOf(target) }), exceptId ? ne(webhook.id, exceptId) : undefined);
  if ((await db.$count(webhook, where)) >= MAX_WEBHOOKS_PER_SCOPE) throw new WebhookError("LIMIT_REACHED");
}

/** Every webhook, or those the filter picks, oldest first, each with its scope. */
export async function adminListWebhooks(db: Database, actor: TeamActor, filter?: WebhookFilter | null): Promise<WebhookSummary[]> {
  requireAdmin(actor);
  return listIn(db, filter ? { kind: "filter", filter } : ALL);
}

/** One webhook with its scope and header names; null when there is none with that id. */
export async function adminGetWebhook(db: Database, cipher: Cipher, actor: TeamActor, id: string): Promise<AdminWebhook | null> {
  requireAdmin(actor);
  const [row] = await listIn(db, ALL, id);
  if (!row) return null;
  return { ...row, headerNames: await headerNamesIn(db, cipher, ALL, id) };
}

/** Creates a webhook; the signing secret is returned once. */
export async function adminCreateWebhook(db: Database, cipher: Cipher, actor: TeamActor, input: AdminWebhookInput): Promise<{ id: string; secret: string }> {
  requireAdmin(actor);
  const data = adminWebhookInputSchema.parse(input);
  const columns = await columnsFor(db, actor, data.scope);
  await assertRoom(db, data.scope);
  const id = newId();
  const secret = generateWebhookSecret();
  const headers = data.headers && Object.keys(data.headers).length > 0 ? data.headers : null;
  await db.transaction(async (tx) => {
    await tx.insert(webhook).values({
      id,
      ...columns,
      url: data.url,
      encryptedSecret: sealSecret(cipher, id, secret),
      triggers: [...data.triggers],
      active: data.active,
      customHeadersSealed: headers ? sealHeaders(cipher, id, headers) : null,
      payloadTemplate: data.payloadTemplate ?? null,
    });
    await recordWebhookEvent(tx, actor, "webhook.created", { id, url: data.url }, { scope: data.scope.kind, triggers: [...data.triggers] });
  });
  return { id, secret };
}

/** Changes the keys sent: url, triggers, active, scope, headers, payload template. */
export async function adminUpdateWebhook(db: Database, cipher: Cipher, actor: TeamActor, id: string, patch: AdminWebhookPatch): Promise<void> {
  requireAdmin(actor);
  const data = adminWebhookPatchSchema.parse(patch);
  const set: Partial<typeof webhook.$inferInsert> = {};
  if (data.url !== undefined) set.url = data.url;
  if (data.triggers !== undefined) set.triggers = [...data.triggers];
  if (data.active !== undefined) set.active = data.active;
  if (data.headers !== undefined) set.customHeadersSealed = data.headers && Object.keys(data.headers).length > 0 ? sealHeaders(cipher, id, data.headers) : null;
  if (data.payloadTemplate !== undefined) set.payloadTemplate = data.payloadTemplate;
  if (data.scope) {
    if (!(await findIn(db, ALL, id))) throw new WebhookError("NOT_FOUND");
    const { ownerUserId, ...columns } = await columnsFor(db, actor, data.scope);
    await assertRoom(db, data.scope, id);
    // An organization or team webhook keeps its owner; only a person or event-type scope names one.
    Object.assign(set, data.scope.kind === "organization" || data.scope.kind === "team" ? columns : { ...columns, ownerUserId });
  }
  if (Object.keys(set).length === 0) {
    if (!(await findIn(db, ALL, id))) throw new WebhookError("NOT_FOUND");
    return;
  }
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(webhook).where(eq(webhook.id, id)).for("update");
    if (!before) throw new WebhookError("NOT_FOUND");
    const [updated] = await tx.update(webhook).set(set).where(eq(webhook.id, id)).returning({ id: webhook.id, url: webhook.url });
    const keys = changedWebhookKeys(before, set);
    if (keys.length) await recordWebhookEvent(tx, actor, "webhook.updated", updated, { keys });
  });
}

export async function adminDeleteWebhook(db: Database, actor: TeamActor, id: string): Promise<void> {
  requireAdmin(actor);
  await db.transaction(async (tx) => {
    const [gone] = await tx.delete(webhook).where(and(eq(webhook.id, id), inScope(ALL))).returning({ id: webhook.id, url: webhook.url });
    if (!gone) throw new WebhookError("NOT_FOUND");
    await recordWebhookEvent(tx, actor, "webhook.deleted", gone, {});
  });
}

/** Replaces the signing secret; the new one is returned once. */
export async function adminRollWebhookSecret(db: Database, cipher: Cipher, actor: TeamActor, id: string): Promise<string> {
  requireAdmin(actor);
  return db.transaction(async (tx) => {
    const secret = await rollSecretIn(tx, cipher, ALL, id);
    const [hook] = await tx.select({ id: webhook.id, url: webhook.url }).from(webhook).where(eq(webhook.id, id));
    await recordWebhookEvent(tx, actor, "webhook.updated", hook, { keys: ["secret"] });
    return secret;
  });
}

/** The delivery log of one webhook, newest first. */
export async function adminListDeliveries(db: Database, actor: TeamActor, webhookId: string, limit?: number): Promise<DeliverySummary[]> {
  requireAdmin(actor);
  return listDeliveriesIn(db, ALL, webhookId, limit);
}

/** Manual retry (API-003) of a failed delivery: resets it and enqueues a fresh job. */
export async function adminRedeliver(deps: { db: Database; enqueue(deliveryId: string): Promise<void> }, actor: TeamActor, deliveryId: string): Promise<void> {
  requireAdmin(actor);
  await resetDeliveryIn(deps.db, ALL, deliveryId);
  await deps.enqueue(deliveryId);
}

/** What the Scope field offers: every team, every active person, every event type but managed copies. */
export async function webhookScopeChoices(db: Database, actor: TeamActor): Promise<WebhookScopeChoices> {
  requireAdmin(actor);
  const [teams, people, eventTypes] = await Promise.all([
    db.select({ id: team.id, name: team.name }).from(team).orderBy(asc(team.name), asc(team.id)),
    db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(isNull(user.disabledAt)).orderBy(asc(user.name), asc(user.id)),
    db
      .select({ id: eventType.id, title: eventType.title, teamId: eventType.teamId, teamName: team.name, ownerName: user.name })
      .from(eventType)
      .innerJoin(user, eq(user.id, eventType.ownerUserId))
      .leftJoin(team, eq(team.id, eventType.teamId))
      .where(isNull(eventType.parentId))
      .orderBy(asc(eventType.title), asc(eventType.id)),
  ]);
  return { teams, people, eventTypes };
}

// Owner-scoped helpers: one person's webhooks (theirs and their event types'), no access check.

export const webhookInputSchema = z.object({
  url: urlSchema,
  eventTypeId: z.string().min(1).max(64).nullable(),
  triggers: triggersSchema,
});

export type WebhookInput = z.infer<typeof webhookInputSchema>;

const ownerScope = (userId: string): WebhookScope => ({ kind: "user", userId });

/** A person's own event types (not team ones), for a person's webhook form. */
export async function listOwnerEventTypes(db: Database, ownerId: string) {
  return db.select({ id: eventType.id, title: eventType.title }).from(eventType).where(personalOf(ownerId)).orderBy(asc(eventType.position), asc(eventType.title));
}

export const listWebhooks = (db: Database, ownerId: string) => listIn(db, ownerScope(ownerId));

/** A person-scope webhook, or one on an event type of the person's own. */
export async function createWebhook(db: Database, cipher: Cipher, ownerId: string, input: WebhookInput): Promise<{ id: string; secret: string }> {
  const data = webhookInputSchema.parse(input);
  if (data.eventTypeId) {
    const [row] = await db.select({ id: eventType.id }).from(eventType).where(and(eq(eventType.id, data.eventTypeId), personalOf(ownerId)));
    if (!row) throw new WebhookError("EVENT_TYPE_NOT_FOUND");
  }
  if ((await countIn(db, ownerScope(ownerId))) >= MAX_WEBHOOKS_PER_SCOPE) throw new WebhookError("LIMIT_REACHED");
  const id = newId();
  const secret = generateWebhookSecret();
  await db.insert(webhook).values({ id, ownerUserId: ownerId, eventTypeId: data.eventTypeId, url: data.url, encryptedSecret: sealSecret(cipher, id, secret), triggers: [...data.triggers] });
  return { id, secret };
}

export const updateWebhook = (db: Database, ownerId: string, id: string, patch: WebhookPatch): Promise<void> => updateIn(db, ownerScope(ownerId), id, patch);

export const deleteWebhook = (db: Database, ownerId: string, id: string): Promise<void> => deleteIn(db, ownerScope(ownerId), id);

export const rollWebhookSecret = (db: Database, cipher: Cipher, ownerId: string, id: string): Promise<string> => rollSecretIn(db, cipher, ownerScope(ownerId), id);

export const listDeliveries = (db: Database, ownerId: string, webhookId: string, limit?: number) => listDeliveriesIn(db, ownerScope(ownerId), webhookId, limit);

export async function redeliver(deps: { db: Database; enqueue(deliveryId: string): Promise<void> }, ownerId: string, deliveryId: string): Promise<void> {
  await resetDeliveryIn(deps.db, ownerScope(ownerId), deliveryId);
  await deps.enqueue(deliveryId);
}

/** API-014: custom headers and payload template. */
export const setWebhookOptions = (db: Database, cipher: Cipher, ownerId: string, id: string, input: DeliveryOptionsInput): Promise<void> =>
  setDeliveryOptionsIn(db, cipher, ownerScope(ownerId), id, input);

export type { DeliveryOptionsInput };
