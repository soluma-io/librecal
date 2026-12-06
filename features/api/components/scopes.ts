import type { ApiScope } from "@/lib/api/keys";

/** The key of each API scope's label in `settings.scopes` (scope names carry `:` and `_`, message keys are camelCase). */
export const SCOPE_KEYS = {
  "profile:read": "profileRead",
  "event_types:read": "eventTypesRead",
  "links:write": "linksWrite",
  "bookings:read": "bookingsRead",
  "bookings:write": "bookingsWrite",
  "meetings:write": "meetingsWrite",
  "teams:read": "teamsRead",
  "teams:members:read": "teamsMembersRead",
  "teams:write": "teamsWrite",
  "bookings:create": "bookingsCreate",
  "event_types:write": "eventTypesWrite",
  "schedules:read": "schedulesRead",
  "schedules:write": "schedulesWrite",
  "slots:read": "slotsRead",
  "webhooks:read": "webhooksRead",
  "webhooks:write": "webhooksWrite",
  "routing_forms:read": "routingFormsRead",
  "workflows:read": "workflowsRead",
} as const satisfies Record<ApiScope, string>;

export type ScopeKey = (typeof SCOPE_KEYS)[ApiScope];

/** What a scope lets an app do, in the page's language; a scope this build does not know shows as it is. */
export function scopeLabel(t: (key: ScopeKey) => string, scope: string): string {
  return scope in SCOPE_KEYS ? t(SCOPE_KEYS[scope as ApiScope]) : scope;
}
