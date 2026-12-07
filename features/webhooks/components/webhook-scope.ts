/**
 * Whose bookings a webhook receives, as Administration > Integrations shows and filters it. A
 * webhook has one of four scopes: the whole organization, one team, one person's bookings, or one
 * event type. The address carries a filter as `?scope=`: a whole kind (`team`) or one of them
 * (`team:<id>`). Pure: the pages, the form and the server action share it.
 */

export const SCOPE_KINDS = ["organization", "team", "person", "eventType"] as const;
export type WebhookScopeKind = (typeof SCOPE_KINDS)[number];

export type WebhookScopeRef =
  | { kind: "organization" }
  | { kind: "team"; id: string }
  | { kind: "person"; id: string }
  | { kind: "eventType"; id: string };

/** A kind alone, or one target of it. */
export type ScopeFilter = { kind: WebhookScopeKind; id?: string };

/** How a kind reads in the address. */
const PARAM: Record<WebhookScopeKind, string> = {
  organization: "organization",
  team: "team",
  person: "person",
  eventType: "event-type",
};
const KIND_OF: Record<string, WebhookScopeKind> = Object.fromEntries(SCOPE_KINDS.map((k) => [PARAM[k], k]));
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** `?scope=` to a filter; anything unknown is no filter. */
export function parseScopeFilter(value: string | null | undefined): ScopeFilter | null {
  if (!value) return null;
  const at = value.indexOf(":");
  const kind = KIND_OF[at === -1 ? value : value.slice(0, at)];
  if (!kind) return null;
  if (at === -1) return { kind };
  const id = value.slice(at + 1);
  if (kind === "organization" || !ID.test(id)) return null;
  return { kind, id };
}

/** A filter back to its `?scope=` value. */
export function scopeFilterParam(filter: ScopeFilter): string {
  return filter.id && filter.kind !== "organization" ? `${PARAM[filter.kind]}:${filter.id}` : PARAM[filter.kind];
}

/** The address of the webhooks list under a filter (none: every webhook). */
export function webhooksHref(filter: ScopeFilter | null, base = "/admin/integrations"): string {
  return filter ? `${base}?scope=${encodeURIComponent(scopeFilterParam(filter))}` : base;
}

/** What a stored webhook row covers. A row with none of the three set is one person's bookings (its owner's). */
export function scopeOfRow(row: {
  instanceWide: boolean;
  teamId: string | null;
  eventTypeId: string | null;
  ownerUserId: string;
}): WebhookScopeRef {
  if (row.instanceWide) return { kind: "organization" };
  if (row.teamId) return { kind: "team", id: row.teamId };
  if (row.eventTypeId) return { kind: "eventType", id: row.eventTypeId };
  return { kind: "person", id: row.ownerUserId };
}

export function matchesFilter(ref: WebhookScopeRef, filter: ScopeFilter | null): boolean {
  if (!filter) return true;
  if (ref.kind !== filter.kind) return false;
  return !filter.id || (ref.kind !== "organization" && ref.id === filter.id);
}

/** Names of the scopes' targets, by id. */
export type ScopeNames = {
  teams: Readonly<Record<string, string>>;
  people: Readonly<Record<string, string>>;
  eventTypes: Readonly<Record<string, string>>;
};

/** `integrations.webhooks.scope.*`: organization, team ({name}), person ({name}), eventType ({title}), and the kinds' plurals. */
export type ScopeT = (key: "organization" | "team" | "person" | "eventType", values?: Record<string, string>) => string;

/** "Organization", "Team Sales", "Ana Ruiz's bookings", "Event type Intro call". A target that is gone reads by its id. */
export function scopeText(ref: WebhookScopeRef, names: ScopeNames, t: ScopeT): string {
  switch (ref.kind) {
    case "organization":
      return t("organization");
    case "team":
      return t("team", { name: names.teams[ref.id] ?? ref.id });
    case "person":
      return t("person", { name: names.people[ref.id] ?? ref.id });
    case "eventType":
      return t("eventType", { title: names.eventTypes[ref.id] ?? ref.id });
  }
}

/** The text of a filter: a kind alone reads as its plural ("Teams"), one target as `scopeText`. */
export function filterText(
  filter: ScopeFilter,
  names: ScopeNames,
  t: ScopeT,
  kinds: Readonly<Record<WebhookScopeKind, string>>,
): string {
  if (!filter.id || filter.kind === "organization") return kinds[filter.kind];
  return scopeText({ kind: filter.kind, id: filter.id }, names, t);
}

/**
 * The Scope field's two parts as a scope: the kind, then (except for the organization) which one.
 * Null until both are picked: Save stays disabled, and the server refuses it.
 */
export function scopeFromFields(
  kind: string | null | undefined,
  target: string | null | undefined,
): WebhookScopeRef | null {
  if (kind === "organization") return { kind };
  if (kind !== "team" && kind !== "person" && kind !== "eventType") return null;
  if (!target || !ID.test(target)) return null;
  return { kind, id: target };
}

/** How many webhooks each kind has, for the list's count chips. */
export function countByKind(refs: readonly WebhookScopeRef[]): Record<WebhookScopeKind, number> {
  const out: Record<WebhookScopeKind, number> = { organization: 0, team: 0, person: 0, eventType: 0 };
  for (const ref of refs) out[ref.kind] += 1;
  return out;
}
