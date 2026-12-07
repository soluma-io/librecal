/**
 * Whose bookings a webhook receives, as Administration > Integrations shows, filters and edits it.
 * A webhook has one of four scopes: the whole organization, one team, one person's bookings, or
 * one event type. Its token (in `?scope=` and the form's `scope` field) is a kind alone
 * (`team`) or one of them (`team:<id>`). Pure: the client form uses it.
 */

import type { WebhookFilter, WebhookScopeInfo, WebhookScopeKind, WebhookTarget } from "../server/scoped";
import type { WebhookScopeChoices } from "../server/service";

export type { WebhookFilter, WebhookScopeInfo, WebhookScopeKind, WebhookTarget };

export const SCOPE_KINDS = [
  "organization",
  "team",
  "person",
  "eventType",
] as const satisfies readonly WebhookScopeKind[];

/** How a kind reads in a token. */
const WORD: Record<WebhookScopeKind, string> = {
  organization: "organization",
  team: "team",
  person: "person",
  eventType: "event-type",
};
const MAX_ID = 64;

/** The id a target or filter points at; none for the organization or a kind alone. */
export function scopeId(scope: WebhookTarget | WebhookFilter | WebhookScopeInfo): string | undefined {
  if ("id" in scope) return scope.id;
  switch (scope.kind) {
    case "team":
      return "teamId" in scope ? scope.teamId : undefined;
    case "person":
      return "userId" in scope ? scope.userId : undefined;
    case "eventType":
      return "eventTypeId" in scope ? scope.eventTypeId : undefined;
    default:
      return undefined;
  }
}

/**
 * "organization", "team", "team:<id>", "person", "person:<id>", "event-type", "event-type:<id>":
 * the services' `scopeToken`, here without their server imports so the client form can use it.
 */
export function scopeToken(scope: WebhookTarget | WebhookFilter): string {
  const id = scope.kind === "organization" ? undefined : scopeId(scope);
  return id ? `${WORD[scope.kind]}:${id}` : WORD[scope.kind];
}

/**
 * The Scope field's two parts as a target: the kind, then (except for the organization) which one.
 * Null until both are picked: Save stays disabled, and the server refuses it.
 */
export function targetFromFields(kind: string | null | undefined, id: string | null | undefined): WebhookTarget | null {
  if (kind === "organization") return { kind };
  if (!id || id.length > MAX_ID) return null;
  switch (kind) {
    case "team":
      return { kind, teamId: id };
    case "person":
      return { kind, userId: id };
    case "eventType":
      return { kind, eventTypeId: id };
    default:
      return null;
  }
}

/** The address of the webhooks list under a filter (none: every webhook). */
export function webhooksHref(filter: WebhookFilter | null, base = "/settings/integrations"): string {
  return filter ? `${base}?scope=${encodeURIComponent(scopeToken(filter))}` : base;
}

export function matchesFilter(scope: WebhookScopeInfo, filter: WebhookFilter | null): boolean {
  if (!filter) return true;
  if (scope.kind !== filter.kind) return false;
  return !filter.id || scopeId(scope) === filter.id;
}

/** `integrations.webhooks.scope.*`: organization, team ({name}), person ({name}), eventType ({title}). */
export type ScopeT = (key: "organization" | "team" | "person" | "eventType", values?: Record<string, string>) => string;

/** "Organization", "Team Sales", "Ana Ruiz's bookings", "Event type Intro call". */
export function scopeText(scope: WebhookScopeInfo, t: ScopeT): string {
  switch (scope.kind) {
    case "organization":
      return t("organization");
    case "team":
      return t("team", { name: scope.teamName });
    case "person":
      return t("person", { name: scope.name });
    case "eventType":
      return t("eventType", { title: scope.title });
  }
}

/**
 * The text of a filter: a kind alone reads as its plural ("Teams"); one target as its scope
 * ("Team Sales"), named from a webhook that has it or else from the Scope field's choices, and by
 * its id only when neither knows it.
 */
export function filterText(
  filter: WebhookFilter,
  scopes: readonly WebhookScopeInfo[],
  t: ScopeT,
  kinds: Readonly<Record<WebhookScopeKind, string>>,
  choices?: WebhookScopeChoices,
): string {
  if (!filter.id || filter.kind === "organization") return kinds[filter.kind];
  const known = scopes.find((s) => matchesFilter(s, filter));
  if (known) return scopeText(known, t);
  const id = filter.id;
  if (filter.kind === "team") {
    const name = choices?.teams.find((x) => x.id === id)?.name;
    if (name) return t("team", { name });
  } else if (filter.kind === "person") {
    const name = choices?.people.find((x) => x.id === id)?.name;
    if (name) return t("person", { name });
  } else {
    const title = choices?.eventTypes.find((x) => x.id === id)?.title;
    if (title) return t("eventType", { title });
  }
  return id;
}

/** How many webhooks each kind has, for the list's count chips. */
export function countByKind(scopes: readonly WebhookScopeInfo[]): Record<WebhookScopeKind, number> {
  const out: Record<WebhookScopeKind, number> = { organization: 0, team: 0, person: 0, eventType: 0 };
  for (const scope of scopes) out[scope.kind] += 1;
  return out;
}
