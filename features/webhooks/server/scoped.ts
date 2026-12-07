import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Database, DbOrTx } from "@/db/client";
import { eventType, team, user, webhook, webhookDelivery } from "@/db/schema";
import type { Cipher } from "@/lib/crypto/encryption";
import { SUBSCRIBABLE_TRIGGERS } from "../payload";
import { WebhookError } from "./errors";

/**
 * Scope-generic webhook queries (API-001). A webhook has one of four scopes: the whole
 * organization (`instance_wide`), a team (`team_id`), one event type (`event_type_id`), or else a
 * person's bookings (`owner_user_id`). Every statement here filters by a `WebhookScope`, so an id
 * outside it is simply NOT_FOUND. Authorization is the caller's job: `service.ts` lets admins
 * reach every webhook (`{ kind: "all" }`).
 */

export type WebhookScopeKind = "organization" | "team" | "person" | "eventType";

/** Where a webhook applies: what an admin picks in its Scope field. */
export type WebhookTarget =
  | { kind: "organization" }
  | { kind: "team"; teamId: string }
  | { kind: "person"; userId: string }
  | { kind: "eventType"; eventTypeId: string };

/** A webhook's scope with the names a list shows. */
export type WebhookScopeInfo =
  | { kind: "organization" }
  | { kind: "team"; teamId: string; teamName: string }
  | { kind: "person"; userId: string; name: string }
  | { kind: "eventType"; eventTypeId: string; title: string; teamId: string | null };

/** A list's scope filter: every webhook of a kind, or those of one team, person or event type. */
export type WebhookFilter = { kind: WebhookScopeKind; id?: string };

/**
 * Which webhooks a statement may touch: all of them (admins), a person's own (`owner_user_id`, no
 * team, not organization-wide; their event-type ones included), one team's, a filter's, or those
 * any of several filters pick.
 */
export type WebhookScope =
  | { kind: "all" }
  | { kind: "user"; userId: string }
  | { kind: "team"; teamId: string }
  | { kind: "filter"; filter: WebhookFilter }
  | { kind: "anyOf"; filters: readonly WebhookFilter[] };

const TOKEN_OF: Record<WebhookScopeKind, string> = { organization: "organization", team: "team", person: "person", eventType: "event-type" };
const KIND_OF: Record<string, WebhookScopeKind> = { organization: "organization", team: "team", person: "person", "event-type": "eventType" };
const MAX_ID = 64;

function idOf(scope: WebhookTarget | WebhookFilter): string | undefined {
  if ("id" in scope) return scope.id;
  if (scope.kind === "team" && "teamId" in scope) return scope.teamId;
  if (scope.kind === "person" && "userId" in scope) return scope.userId;
  if (scope.kind === "eventType" && "eventTypeId" in scope) return scope.eventTypeId;
  return undefined;
}

/** The URL and form token of a scope: "organization", "team", "team:<id>", "person:<id>", "event-type:<id>" … */
export function scopeToken(scope: WebhookTarget | WebhookFilter): string {
  const id = scope.kind === "organization" ? undefined : idOf(scope);
  return id ? `${TOKEN_OF[scope.kind]}:${id}` : TOKEN_OF[scope.kind];
}

function parseToken(token: string | null | undefined): WebhookFilter | null {
  if (!token) return null;
  const at = token.indexOf(":");
  const kind = KIND_OF[at < 0 ? token : token.slice(0, at)];
  const id = at < 0 ? undefined : token.slice(at + 1);
  if (!kind || id === "" || (id !== undefined && (id.length > MAX_ID || kind === "organization"))) return null;
  return id === undefined ? { kind } : { kind, id };
}

/** `?scope=` as a filter; null (every webhook) when it is missing or not a scope token. */
export const parseWebhookFilter = (token: string | null | undefined): WebhookFilter | null => parseToken(token);

/** The Scope field as a target; null unless it is "organization" or a kind with an id. */
export function parseWebhookTarget(token: string | null | undefined): WebhookTarget | null {
  const parsed = parseToken(token);
  if (!parsed) return null;
  if (parsed.kind === "organization") return { kind: "organization" };
  if (!parsed.id) return null;
  if (parsed.kind === "team") return { kind: "team", teamId: parsed.id };
  if (parsed.kind === "person") return { kind: "person", userId: parsed.id };
  return { kind: "eventType", eventTypeId: parsed.id };
}

/** Person scope: neither organization-wide nor a team's nor one event type's. */
export const personScope = (): SQL => and(eq(webhook.instanceWide, false), isNull(webhook.teamId), isNull(webhook.eventTypeId))!;

function filterWhere(filter: WebhookFilter): SQL {
  switch (filter.kind) {
    case "organization":
      return eq(webhook.instanceWide, true);
    case "team":
      return filter.id ? eq(webhook.teamId, filter.id) : isNotNull(webhook.teamId);
    case "person":
      return filter.id ? and(personScope(), eq(webhook.ownerUserId, filter.id))! : personScope();
    case "eventType":
      return filter.id ? eq(webhook.eventTypeId, filter.id) : isNotNull(webhook.eventTypeId);
  }
}

export const RECENT_DELIVERIES = 20;

export const triggersSchema = z.array(z.enum(SUBSCRIBABLE_TRIGGERS)).min(1, "Choose at least one trigger").max(SUBSCRIBABLE_TRIGGERS.length);

export type WebhookPatch = { active?: boolean; triggers?: string[] };

/** `whsec_` + 32 random bytes (base64url). Shown once; stored encrypted. */
export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

export const sealSecret = (cipher: Cipher, webhookId: string, secret: string): string => cipher.encrypt(secret, webhookId);
export const openSecret = (cipher: Cipher, webhookId: string, sealed: string): string => cipher.decrypt(sealed, webhookId);

export function inScope(scope: WebhookScope): SQL {
  switch (scope.kind) {
    case "all":
      return sql`true`;
    case "user":
      return and(eq(webhook.ownerUserId, scope.userId), isNull(webhook.teamId), eq(webhook.instanceWide, false))!;
    case "team":
      return eq(webhook.teamId, scope.teamId);
    case "filter":
      return filterWhere(scope.filter);
    case "anyOf":
      return scope.filters.length ? or(...scope.filters.map(filterWhere))! : sql`false`;
  }
}

type ScopeColumns = {
  instanceWide: boolean;
  teamId: string | null;
  teamName: string | null;
  ownerUserId: string;
  ownerName: string;
  eventTypeId: string | null;
  eventTypeTitle: string | null;
  eventTypeTeamId: string | null;
};

/** The scope of a stored row, with its names. */
export function scopeInfo(row: ScopeColumns): WebhookScopeInfo {
  if (row.instanceWide) return { kind: "organization" };
  if (row.teamId) return { kind: "team", teamId: row.teamId, teamName: row.teamName ?? "" };
  if (row.eventTypeId) return { kind: "eventType", eventTypeId: row.eventTypeId, title: row.eventTypeTitle ?? "", teamId: row.eventTypeTeamId };
  return { kind: "person", userId: row.ownerUserId, name: row.ownerName };
}

export async function countIn(db: Database, scope: WebhookScope): Promise<number> {
  return db.$count(webhook, inScope(scope));
}

/** The webhooks of a scope (or the one with `id` in it), oldest first, each with its scope's names. */
export async function listIn(db: Database, scope: WebhookScope, id?: string) {
  const rows = await db
    .select({
      id: webhook.id,
      url: webhook.url,
      eventTypeId: webhook.eventTypeId,
      eventTypeTitle: eventType.title,
      triggers: webhook.triggers,
      active: webhook.active,
      payloadVersion: webhook.payloadVersion,
      /** Header values are never listed; `headerNamesIn` returns the names. */
      hasHeaders: isNotNull(webhook.customHeadersSealed).mapWith(Boolean),
      payloadTemplate: webhook.payloadTemplate,
      createdAt: webhook.createdAt,
      instanceWide: webhook.instanceWide,
      teamId: webhook.teamId,
      teamName: team.name,
      ownerUserId: webhook.ownerUserId,
      ownerName: user.name,
      eventTypeTeamId: eventType.teamId,
    })
    .from(webhook)
    .innerJoin(user, eq(user.id, webhook.ownerUserId))
    .leftJoin(eventType, eq(eventType.id, webhook.eventTypeId))
    .leftJoin(team, eq(team.id, webhook.teamId))
    .where(and(inScope(scope), id === undefined ? undefined : eq(webhook.id, id)))
    .orderBy(asc(webhook.createdAt), asc(webhook.id));
  return rows.map(({ instanceWide, teamId, teamName, ownerUserId, ownerName, eventTypeTeamId, ...row }) => ({
    ...row,
    scope: scopeInfo({ instanceWide, teamId, teamName, ownerUserId, ownerName, eventTypeId: row.eventTypeId, eventTypeTitle: row.eventTypeTitle, eventTypeTeamId }),
  }));
}

export type WebhookSummary = Awaited<ReturnType<typeof listIn>>[number];

export async function updateIn(db: Database, scope: WebhookScope, id: string, patch: WebhookPatch): Promise<void> {
  const set = {
    ...(patch.active === undefined ? {} : { active: patch.active }),
    ...(patch.triggers === undefined ? {} : { triggers: [...triggersSchema.parse(patch.triggers)] }),
  };
  if (Object.keys(set).length === 0) return;
  const updated = await db.update(webhook).set(set).where(and(eq(webhook.id, id), inScope(scope))).returning({ id: webhook.id });
  if (updated.length === 0) throw new WebhookError("NOT_FOUND");
}

export async function deleteIn(db: Database, scope: WebhookScope, id: string): Promise<void> {
  const deleted = await db.delete(webhook).where(and(eq(webhook.id, id), inScope(scope))).returning({ id: webhook.id });
  if (deleted.length === 0) throw new WebhookError("NOT_FOUND");
}

export async function rollSecretIn(db: DbOrTx, cipher: Cipher, scope: WebhookScope, id: string): Promise<string> {
  const secret = generateWebhookSecret();
  const updated = await db
    .update(webhook)
    .set({ encryptedSecret: sealSecret(cipher, id, secret) })
    .where(and(eq(webhook.id, id), inScope(scope)))
    .returning({ id: webhook.id });
  if (updated.length === 0) throw new WebhookError("NOT_FOUND");
  return secret;
}

export async function findIn(db: Database, scope: WebhookScope, id: string) {
  const [row] = await db.select().from(webhook).where(and(eq(webhook.id, id), inScope(scope)));
  return row ?? null;
}

export async function listDeliveriesIn(db: Database, scope: WebhookScope, webhookId: string, limit = RECENT_DELIVERIES) {
  return db
    .select({
      id: webhookDelivery.id,
      trigger: webhookDelivery.trigger,
      status: webhookDelivery.status,
      attempts: webhookDelivery.attempts,
      responseStatus: webhookDelivery.responseStatus,
      latencyMs: webhookDelivery.latencyMs,
      error: webhookDelivery.error,
      createdAt: webhookDelivery.createdAt,
      updatedAt: webhookDelivery.updatedAt,
    })
    .from(webhookDelivery)
    .innerJoin(webhook, eq(webhook.id, webhookDelivery.webhookId))
    .where(and(eq(webhookDelivery.webhookId, webhookId), inScope(scope)))
    .orderBy(desc(webhookDelivery.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}

export type DeliverySummary = Awaited<ReturnType<typeof listDeliveriesIn>>[number];

/** Puts a failed delivery of this scope back to pending; the caller enqueues the job. */
export async function resetDeliveryIn(db: Database, scope: WebhookScope, deliveryId: string): Promise<string> {
  const [row] = await db
    .select({ id: webhookDelivery.id, status: webhookDelivery.status })
    .from(webhookDelivery)
    .innerJoin(webhook, eq(webhook.id, webhookDelivery.webhookId))
    .where(and(eq(webhookDelivery.id, deliveryId), inScope(scope)));
  if (!row) throw new WebhookError("NOT_FOUND");
  if (row.status !== "failed") throw new WebhookError("NOT_RETRYABLE");
  const updated = await db
    .update(webhookDelivery)
    .set({ status: "pending", error: null })
    .where(and(eq(webhookDelivery.id, deliveryId), eq(webhookDelivery.status, "failed")))
    .returning({ id: webhookDelivery.id });
  if (updated.length === 0) throw new WebhookError("NOT_RETRYABLE");
  return deliveryId;
}
