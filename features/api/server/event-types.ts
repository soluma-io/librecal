import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { Database } from "@/db/client";
import { eventType, eventTypeHost, team } from "@/db/schema";
import { LOCATION_LABELS, type LocationKind } from "@/features/event-types/schemas";
import { createPrivateLink } from "@/features/event-types/server/private-links";
import { durationsOf, getEventType, listEventTypes } from "@/features/event-types/server/service";
import type { Cipher } from "@/lib/crypto/encryption";

/** Event types with their booking links, as the REST API shows them (API-009). */

type Ctx = { appUrl: string; meetingServerName: string | null; username: string | null };

const label = (kind: LocationKind, meetingServerName: string | null) =>
  kind === "meeting_server" && meetingServerName ? meetingServerName : (LOCATION_LABELS[kind] ?? kind);

export async function listApiEventTypes(db: Database, userId: string, ctx: Ctx) {
  const personal = await listEventTypes(db, userId);
  const own = personal.map((et) => ({
    id: et.id,
    title: et.title,
    slug: et.slug,
    description: et.description,
    durations: durationsOf(et),
    enabled: et.enabled,
    hidden: et.hidden,
    linkOnly: et.linkOnly,
    requiresConfirmation: et.requiresConfirmation,
    locations: et.locations.map((l) => ({ kind: l.kind, label: label(l.kind, ctx.meetingServerName) })),
    team: null as { name: string } | null,
    // Link-only event types are booked through one-time links (EVT-015), not this page.
    url: ctx.username && !et.linkOnly ? `${ctx.appUrl}/${ctx.username}/${et.slug}` : null,
    canMakeOneTimeLinks: true,
  }));
  // Team event types the person hosts (TEAM-001): their team page link.
  const teamRows = await db
    .select({ id: eventType.id, title: eventType.title, slug: eventType.slug, description: eventType.description, durationMinutes: eventType.durationMinutes, enabled: eventType.enabled, hidden: eventType.hidden, linkOnly: eventType.linkOnly, requiresConfirmation: eventType.requiresConfirmation, teamName: team.name, teamSlug: team.slug })
    .from(eventType)
    .innerJoin(team, eq(team.id, eventType.teamId))
    .innerJoin(eventTypeHost, and(eq(eventTypeHost.eventTypeId, eventType.id), eq(eventTypeHost.userId, userId)))
    .where(isNotNull(eventType.teamId))
    .orderBy(asc(team.name), asc(eventType.position));
  const teams = teamRows.map((r) => ({
    id: r.id,
    title: r.title,
    slug: r.slug,
    description: r.description,
    durations: [r.durationMinutes],
    enabled: r.enabled,
    hidden: r.hidden,
    linkOnly: r.linkOnly,
    requiresConfirmation: r.requiresConfirmation,
    locations: [] as { kind: LocationKind; label: string }[],
    team: { name: r.teamName },
    url: !r.linkOnly ? `${ctx.appUrl}/team/${r.teamSlug}/${r.slug}` : null,
    canMakeOneTimeLinks: false,
  }));
  return [...own, ...teams];
}

/** A single-use booking link (EVT-015) for one of the person's own event types, or null. */
export async function makeOneTimeLink(db: Database, cipher: Cipher, userId: string, eventTypeId: string, ctx: Ctx, expiresAt: Date | null): Promise<{ url: string; expiresAt: string | null } | null> {
  if (!ctx.username || !eventTypeId || eventTypeId.length > 64) return null;
  const et = await getEventType(db, userId, eventTypeId);
  if (!et || et.teamId) return null;
  const token = await createPrivateLink(db, cipher, userId, eventTypeId, expiresAt);
  return { url: `${ctx.appUrl}/${ctx.username}/${et.slug}?link=${encodeURIComponent(token)}`, expiresAt: expiresAt?.toISOString() ?? null };
}
