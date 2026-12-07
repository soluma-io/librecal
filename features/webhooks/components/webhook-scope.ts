/**
 * Whose bookings a webhook receives, as Administration > Integrations shows, filters and edits it.
 * A webhook has one of four scopes: the whole organization, one team, one person's bookings, or
 * one event type. Its token (in `?scope=` and the form's `scope` field) is a kind alone
 * (`team`) or one of them (`team:<id>`). Pure, so the client form shares it with the server.
 */

export const SCOPE_KINDS = ["organization", "team", "person", "eventType"] as const;
export type WebhookScopeKind = (typeof SCOPE_KINDS)[number];

/** Where a webhook applies: what the admin picks in the Scope field. */
export type WebhookTarget =
  | { kind: "organization" }
  | { kind: "team"; teamId: string }
  | { kind: "person"; userId: string }
  | { kind: "eventType"; eventTypeId: string };

/** A webhook's scope with the names the Scope column shows. */
export type WebhookScopeInfo =
  | { kind: "organization" }
  | { kind: "team"; teamId: string; teamName: string }
  | { kind: "person"; userId: string; name: string }
  | { kind: "eventType"; eventTypeId: string; title: string; teamId: string | null };

/** The list's scope filter: every webhook of a kind, or those of one team / person / event type. */
export type WebhookFilter = { kind: WebhookScopeKind; id?: string };

/** How a kind reads in a token. */
const WORD: Record<WebhookScopeKind, string> = {
  organization: "organization",
  team: "team",
  person: "person",
  eventType: "event-type",
};
const KIND_OF: Record<string, WebhookScopeKind> = Object.fromEntries(SCOPE_KINDS.map((k) => [WORD[k], k]));
const ID = /^[A-Za-z0-9_-]{1,64}$/;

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

/** "organization", "team", "team:<id>", "person", "person:<id>", "event-type", "event-type:<id>". */
export function scopeToken(scope: WebhookTarget | WebhookFilter): string {
  const id = scope.kind === "organization" ? undefined : scopeId(scope);
  return id ? `${WORD[scope.kind]}:${id}` : WORD[scope.kind];
}

/** `?scope=` to a filter; null (show all) for a missing or unknown token. */
export function parseWebhookFilter(token: string | null | undefined): WebhookFilter | null {
  if (!token) return null;
  const at = token.indexOf(":");
  const kind = KIND_OF[at === -1 ? token : token.slice(0, at)];
  if (!kind) return null;
  if (at === -1) return { kind };
  const id = token.slice(at + 1);
  if (kind === "organization" || !ID.test(id)) return null;
  return { kind, id };
}

/** The form's `scope` field to a target; null unless it is "organization" or a kind with an id. */
export function parseWebhookTarget(token: string | null | undefined): WebhookTarget | null {
  const filter = parseWebhookFilter(token);
  if (!filter) return null;
  return targetFromFields(filter.kind, filter.id);
}

/**
 * The Scope field's two parts as a target: the kind, then (except for the organization) which one.
 * Null until both are picked: Save stays disabled, and the server refuses it.
 */
export function targetFromFields(kind: string | null | undefined, id: string | null | undefined): WebhookTarget | null {
  if (kind === "organization") return { kind };
  if (!id || !ID.test(id)) return null;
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
export function webhooksHref(filter: WebhookFilter | null, base = "/admin/integrations"): string {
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

/** The text of a filter: a kind alone reads as its plural ("Teams"), one target as its scope (or its id when no webhook has it). */
export function filterText(
  filter: WebhookFilter,
  scopes: readonly WebhookScopeInfo[],
  t: ScopeT,
  kinds: Readonly<Record<WebhookScopeKind, string>>,
): string {
  if (!filter.id || filter.kind === "organization") return kinds[filter.kind];
  const known = scopes.find((s) => matchesFilter(s, filter));
  return known ? scopeText(known, t) : filter.id;
}

/** How many webhooks each kind has, for the list's count chips. */
export function countByKind(scopes: readonly WebhookScopeInfo[]): Record<WebhookScopeKind, number> {
  const out: Record<WebhookScopeKind, number> = { organization: 0, team: 0, person: 0, eventType: 0 };
  for (const scope of scopes) out[scope.kind] += 1;
  return out;
}
