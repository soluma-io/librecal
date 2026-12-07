import { and, arrayOverlaps, eq, inArray, isNotNull, isNull, or, type SQL } from "drizzle-orm";
import type { Database } from "@/db/client";
import { eventType, eventTypeHost, membership, team, webhook } from "@/db/schema";
import { type AppForPerson, listAppsForPerson } from "@/features/apps/server/service";
import type { WebhookTrigger } from "@/features/webhooks/payload";

/** Every trigger a booking's delivery can carry; a webhook with none of them receives no booking. */
export const BOOKING_TRIGGERS = [
  "BOOKING_CREATED",
  "BOOKING_REQUESTED",
  "BOOKING_CANCELLED",
  "BOOKING_RESCHEDULED",
  "BOOKING_REJECTED",
  "BOOKING_REASSIGNED",
  "BOOKING_NO_SHOW_UPDATED",
  "MEETING_ENDED",
  "MEETING_STARTED",
  "LOCATION_UPDATED",
] as const satisfies readonly WebhookTrigger[];

/**
 * What Settings > Apps shows a person, read only: the apps an admin installed that may act for
 * them, and the webhooks whose scope covers their bookings. A webhook is shown by its scope and
 * the host of its address only, never the full address or anything that signs or authorizes it.
 */

/** A webhook's scope as the person sees it ("person" is always their own bookings). */
export type ReachScope =
  | { kind: "organization" }
  | { kind: "person" }
  | { kind: "team"; name: string }
  | { kind: "eventType"; title: string };

export type ReachingWebhook = { id: string; host: string; scope: ReachScope };

export type SettingsApps = { apps: AppForPerson[]; webhooks: ReachingWebhook[] };

/** The host (and port) of an address, without its scheme, credentials, path or query. */
export function addressHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    // Stored addresses are validated URLs; anything else shows only up to its first "/", "?" or "#", after any "user@".
    const rest = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
    return rest.split(/[/?#]/, 1)[0].replace(/^.*@/, "");
  }
}

const KIND_ORDER: Record<ReachScope["kind"], number> = { organization: 0, person: 1, team: 2, eventType: 3 };
const scopeName = (scope: ReachScope) => (scope.kind === "team" ? scope.name : scope.kind === "eventType" ? scope.title : "");

/** Organization first, then the person's own, then teams and event types by name; then by host. */
export function sortReaching(rows: ReachingWebhook[]): ReachingWebhook[] {
  return [...rows].sort(
    (a, b) =>
      KIND_ORDER[a.scope.kind] - KIND_ORDER[b.scope.kind] ||
      scopeName(a.scope).localeCompare(scopeName(b.scope)) ||
      a.host.localeCompare(b.host) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * The active webhooks with a booking trigger whose scope covers a person's bookings, as delivery
 * picks them: organization-wide ones, person-scope ones for them, event-type ones on an event type
 * they own (a managed copy is covered by its team template's too) or host (a team type that makes
 * every team member a host included), and team-scope ones for a team whose event type they host or
 * whose template they hold a copy of. Being in a team alone sends none of their bookings to it.
 */
export async function webhooksReachingPerson(db: Database, userId: string): Promise<ReachingWebhook[]> {
  const teamIds = (await db.select({ teamId: membership.teamId }).from(membership).where(eq(membership.userId, userId))).map((r) => r.teamId);
  const [owned, hosted, allMembers] = await Promise.all([
    db
      .select({ id: eventType.id, parentId: eventType.parentId })
      .from(eventType)
      .where(and(eq(eventType.ownerUserId, userId), isNull(eventType.teamId))),
    db.select({ id: eventTypeHost.eventTypeId }).from(eventTypeHost).where(eq(eventTypeHost.userId, userId)),
    teamIds.length
      ? db
          .select({ id: eventType.id })
          .from(eventType)
          .where(and(inArray(eventType.teamId, teamIds), eq(eventType.assignAllTeamMembers, true)))
      : Promise.resolve([]),
  ]);
  const eventTypeIds = [
    ...new Set([...owned.flatMap((e) => (e.parentId ? [e.id, e.parentId] : [e.id])), ...hosted.map((e) => e.id), ...allMembers.map((e) => e.id)]),
  ];

  const reachedTeamIds = eventTypeIds.length
    ? (
        await db
          .selectDistinct({ teamId: eventType.teamId })
          .from(eventType)
          .where(and(inArray(eventType.id, eventTypeIds), isNotNull(eventType.teamId)))
      ).flatMap((r) => (r.teamId ? [r.teamId] : []))
    : [];

  const personScope = and(eq(webhook.instanceWide, false), isNull(webhook.teamId), isNull(webhook.eventTypeId), eq(webhook.ownerUserId, userId));
  const covers: SQL[] = [eq(webhook.instanceWide, true), personScope!];
  if (reachedTeamIds.length) covers.push(inArray(webhook.teamId, reachedTeamIds));
  if (eventTypeIds.length) covers.push(and(isNotNull(webhook.eventTypeId), inArray(webhook.eventTypeId, eventTypeIds))!);

  const rows = await db
    .select({
      id: webhook.id,
      url: webhook.url,
      instanceWide: webhook.instanceWide,
      teamName: team.name,
      eventTypeTitle: eventType.title,
    })
    .from(webhook)
    .leftJoin(team, eq(team.id, webhook.teamId))
    .leftJoin(eventType, eq(eventType.id, webhook.eventTypeId))
    .where(and(eq(webhook.active, true), arrayOverlaps(webhook.triggers, [...BOOKING_TRIGGERS]), or(...covers)));

  return sortReaching(
    rows.map((r) => ({
      id: r.id,
      host: addressHost(r.url),
      scope:
        r.instanceWide ? { kind: "organization" }
        : r.teamName !== null ? { kind: "team", name: r.teamName }
        : r.eventTypeTitle !== null ? { kind: "eventType", title: r.eventTypeTitle }
        : { kind: "person" },
    })),
  );
}

/** Everything Settings > Apps shows the person. */
export async function settingsApps(db: Database, userId: string): Promise<SettingsApps> {
  const [apps, webhooks] = await Promise.all([listAppsForPerson(db, userId), webhooksReachingPerson(db, userId)]);
  return { apps, webhooks };
}
