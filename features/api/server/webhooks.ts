import { and, desc, eq, lt, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { Database } from "@/db/client";
import { webhookDelivery } from "@/db/schema";
import { createWebhookBody, patchWebhookBody } from "@/features/api/openapi/webhooks";
import { type ApiResult, bad, good, invalid } from "@/features/api/server/event-types";
import { decodeCursor, encodeCursor } from "@/features/api/server/bookings";
import { requireTeamRole, TeamError } from "@/features/teams/server/access";
import { emitPing, emitTeamPing } from "@/features/webhooks/server/emit";
import { deliveryOptionsSchema, headerNamesIn, openHeaders, setDeliveryOptionsIn } from "@/features/webhooks/server/options";
import { deleteIn, findIn, listIn, resetDeliveryIn, updateIn, type WebhookScope, type WebhookSummary } from "@/features/webhooks/server/scoped";
import { createTeamWebhook } from "@/features/webhooks/server/team-service";
import { createWebhook, WebhookError } from "@/features/webhooks/server/service";
import { checkWebhookUrl } from "@/features/webhooks/server/url";
import type { Cipher } from "@/lib/crypto/encryption";

/**
 * Webhooks through the API (API-009): the caller's own, or a team's with `teamId` (admin). The
 * services do the work; this file maps their errors, keeps header values out of every answer and
 * lets an edit of one delivery option leave the other alone.
 */

const NO_WEBHOOK = "No such webhook.";

export type WebhookDeps = { allowPrivate: boolean; enqueue(deliveryId: string): Promise<void> };

function failure(error: unknown): ApiResult<never> {
  if (error instanceof WebhookError) {
    switch (error.code) {
      case "NOT_FOUND":
        return bad("not_found", NO_WEBHOOK);
      case "EVENT_TYPE_NOT_FOUND":
        return bad("validation_failed", "Invalid body.", [{ path: "eventTypeId", issue: "Not one of your event types" }]);
      case "LIMIT_REACHED":
        return bad("conflict", "You have reached the maximum number of webhooks.");
      case "NOT_RETRYABLE":
        return bad("conflict", "Only failed deliveries can be retried.");
    }
  }
  if (error instanceof TeamError) return error.code === "FORBIDDEN" ? bad("forbidden", "Only team admins can manage team webhooks.") : bad("not_found", "No such team.");
  if (error instanceof z.ZodError) return invalid(error);
  throw error;
}

const isTeamId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 64;

/** The caller's personal scope, or the team's when `teamId` is sent and the caller administers it. */
export async function webhookScope(db: Database, actorId: string, teamId?: string | null): Promise<ApiResult<WebhookScope>> {
  if (teamId === undefined || teamId === null) return good({ kind: "user", userId: actorId });
  if (!isTeamId(teamId)) return bad("validation_failed", "Invalid query.", [{ path: "teamId", issue: "Expected a team id" }]);
  try {
    await requireTeamRole(db, actorId, teamId, "admin");
    return good({ kind: "team", teamId });
  } catch (error) {
    return failure(error);
  }
}

async function view(db: Database, cipher: Cipher, scope: WebhookScope, hook: WebhookSummary) {
  return {
    id: hook.id,
    url: hook.url,
    teamId: scope.kind === "team" ? scope.teamId : null,
    eventTypeId: hook.eventTypeId,
    triggers: hook.triggers,
    active: hook.active,
    // Names only: the values are sealed and never leave the server.
    headerNames: hook.hasHeaders ? await headerNamesIn(db, cipher, scope, hook.id) : [],
    payloadTemplate: hook.payloadTemplate,
    createdAt: hook.createdAt.toISOString(),
  };
}
export type WebhookView = Awaited<ReturnType<typeof view>>;

async function viewOf(db: Database, cipher: Cipher, scope: WebhookScope, id: string): Promise<WebhookView> {
  const hook = (await listIn(db, scope)).find((h) => h.id === id);
  if (!hook) throw new WebhookError("NOT_FOUND");
  return view(db, cipher, scope, hook);
}

export async function listApiWebhooks(db: Database, cipher: Cipher, scope: WebhookScope): Promise<ApiResult<WebhookView[]>> {
  try {
    return good(await Promise.all((await listIn(db, scope)).map((hook) => view(db, cipher, scope, hook))));
  } catch (error) {
    return failure(error);
  }
}

export async function getApiWebhook(db: Database, cipher: Cipher, scope: WebhookScope, id: string): Promise<ApiResult<WebhookView>> {
  try {
    return good(await viewOf(db, cipher, scope, id));
  } catch (error) {
    return failure(error);
  }
}

/** 201 data: the webhook plus its signing secret, which no other answer carries. */
export async function createApiWebhook(db: Database, cipher: Cipher, actorId: string, body: unknown, deps: Pick<WebhookDeps, "allowPrivate">): Promise<ApiResult<WebhookView & { secret: string }>> {
  const parsed = createWebhookBody.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const { teamId, url, triggers, eventTypeId, headers, payloadTemplate } = parsed.data;
  if (teamId !== undefined && eventTypeId != null) return bad("validation_failed", "Invalid body.", [{ path: "eventTypeId", issue: "A team webhook covers all of the team's event types" }]);
  const options = deliveryOptionsSchema.safeParse({ headers: headers ?? null, payloadTemplate: payloadTemplate ?? null });
  if (!options.success) return invalid(options.error);
  if (teamId !== undefined) {
    const allowed = await webhookScope(db, actorId, teamId);
    if (!allowed.ok) return allowed;
  }
  const checked = await checkWebhookUrl(url, { allowPrivate: deps.allowPrivate });
  if (!checked.ok) return bad("validation_failed", "Invalid body.", [{ path: "url", issue: checked.message }]);
  try {
    const input = { url: checked.url, triggers };
    const created = teamId === undefined ? await createWebhook(db, cipher, actorId, { ...input, eventTypeId: eventTypeId ?? null }) : await createTeamWebhook(db, cipher, actorId, teamId, input);
    const scope: WebhookScope = teamId === undefined ? { kind: "user", userId: actorId } : { kind: "team", teamId };
    if (headers || payloadTemplate) await setDeliveryOptionsIn(db, cipher, scope, created.id, { headers: headers ?? null, payloadTemplate: payloadTemplate ?? null });
    return good({ ...(await viewOf(db, cipher, scope, created.id)), secret: created.secret });
  } catch (error) {
    return failure(error);
  }
}

/**
 * Only the keys sent change. `setDeliveryOptionsIn` writes headers and template together, so it
 * runs only when one of them is sent, with the other read back from the stored row.
 */
export async function patchApiWebhook(db: Database, cipher: Cipher, scope: WebhookScope, id: string, body: unknown): Promise<ApiResult<WebhookView>> {
  const parsed = patchWebhookBody.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const { active, triggers, headers, payloadTemplate } = parsed.data;
  try {
    const row = await findIn(db, scope, id);
    if (!row) return bad("not_found", NO_WEBHOOK);
    const touchesOptions = headers !== undefined || payloadTemplate !== undefined;
    const options = touchesOptions
      ? deliveryOptionsSchema.safeParse({
          headers: headers !== undefined ? headers : openHeaders(cipher, id, row.customHeadersSealed),
          payloadTemplate: payloadTemplate !== undefined ? payloadTemplate : row.payloadTemplate,
        })
      : null;
    if (options && !options.success) return invalid(options.error);
    await updateIn(db, scope, id, { active, triggers });
    if (options?.success) await setDeliveryOptionsIn(db, cipher, scope, id, options.data);
    return good(await viewOf(db, cipher, scope, id));
  } catch (error) {
    return failure(error);
  }
}

export async function deleteApiWebhook(db: Database, scope: WebhookScope, id: string): Promise<ApiResult<null>> {
  try {
    await deleteIn(db, scope, id);
    return good(null);
  } catch (error) {
    return failure(error);
  }
}

/**
 * The rows older than a cursor, for a newest-first listing. Times compare at the millisecond
 * the cursor carries, since the column keeps microseconds.
 */
export function olderThan(createdAt: PgColumn, idColumn: PgColumn, after: { start: Date; id: string }): SQL {
  const at = sql`date_trunc('milliseconds', ${createdAt})`;
  const cursor = sql`${after.start.toISOString()}::timestamptz`;
  return or(sql`${at} < ${cursor}`, and(sql`${at} = ${cursor}`, lt(idColumn, after.id)))!;
}

export const newestFirst = (createdAt: PgColumn, idColumn: PgColumn) => [desc(sql`date_trunc('milliseconds', ${createdAt})`), desc(idColumn)];

export type DeliveryView = Pick<typeof webhookDelivery.$inferSelect, "id" | "trigger" | "status" | "attempts" | "responseStatus" | "latencyMs" | "error"> & { createdAt: string; updatedAt: string };

export type Page = { limit: number; cursor?: string };

export async function listApiDeliveries(db: Database, scope: WebhookScope, id: string, page: Page): Promise<ApiResult<{ deliveries: DeliveryView[]; nextCursor: string | null }>> {
  const after = page.cursor ? decodeCursor(page.cursor) : null;
  if (page.cursor && !after) return bad("validation_failed", "Invalid cursor.");
  try {
    if (!(await findIn(db, scope, id))) return bad("not_found", NO_WEBHOOK);
    const rows = await db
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
      .where(and(eq(webhookDelivery.webhookId, id), after ? olderThan(webhookDelivery.createdAt, webhookDelivery.id, after) : undefined))
      .orderBy(...newestFirst(webhookDelivery.createdAt, webhookDelivery.id))
      .limit(page.limit + 1);
    const shown = rows.slice(0, page.limit);
    const last = shown.at(-1);
    return good({
      deliveries: shown.map((d) => ({ ...d, createdAt: d.createdAt.toISOString(), updatedAt: d.updatedAt.toISOString() })),
      nextCursor: rows.length > page.limit && last ? encodeCursor(last.createdAt, last.id) : null,
    });
  } catch (error) {
    return failure(error);
  }
}

/** Puts a failed delivery of this webhook back to pending and queues it again. */
export async function redeliverApi(db: Database, scope: WebhookScope, id: string, deliveryId: string, deps: Pick<WebhookDeps, "enqueue">): Promise<ApiResult<{ deliveryId: string }>> {
  if (!deliveryId || deliveryId.length > 64) return bad("not_found", "No such delivery.");
  try {
    const [row] = await db.select({ webhookId: webhookDelivery.webhookId }).from(webhookDelivery).where(eq(webhookDelivery.id, deliveryId));
    if (!row || row.webhookId !== id || !(await findIn(db, scope, id))) return bad("not_found", "No such delivery.");
    await resetDeliveryIn(db, scope, deliveryId);
    await deps.enqueue(deliveryId);
    return good({ deliveryId });
  } catch (error) {
    return failure(error);
  }
}

/** Queues a PING delivery, even for a paused webhook. */
export async function pingApi(db: Database, actorId: string, scope: WebhookScope, id: string, deps: Pick<WebhookDeps, "enqueue">): Promise<ApiResult<{ deliveryId: string }>> {
  try {
    const emit = { db, enqueue: deps.enqueue };
    const deliveryId = scope.kind === "user" ? await emitPing(emit, id, actorId) : await emitTeamPing(emit, actorId, scope.teamId, id);
    return good({ deliveryId });
  } catch (error) {
    return failure(error);
  }
}
