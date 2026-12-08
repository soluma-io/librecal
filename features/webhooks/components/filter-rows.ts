import { SUBSCRIBABLE_TRIGGERS, type SubscribableTrigger } from "../payload";

/**
 * A webhook's triggers as the rows of its Filters section: each row picks what it is about
 * (bookings, meetings, routing forms, out of office) and one event of it, or all of them.
 */

export const TRIGGER_GROUPS = {
  booking: [
    "BOOKING_CREATED",
    "BOOKING_REQUESTED",
    "BOOKING_CANCELLED",
    "BOOKING_RESCHEDULED",
    "BOOKING_REJECTED",
    "BOOKING_REASSIGNED",
    "BOOKING_NO_SHOW_UPDATED",
    "BOOKING_PAID",
    "LOCATION_UPDATED",
  ],
  meeting: ["MEETING_STARTED", "MEETING_ENDED"],
  form: ["FORM_SUBMITTED", "FORM_SUBMITTED_NO_EVENT", "ROUTING_FORM_FALLBACK_HIT"],
  outOfOffice: ["OOO_CREATED"],
} as const satisfies Record<string, readonly SubscribableTrigger[]>;

export type TriggerGroup = keyof typeof TRIGGER_GROUPS;
export const GROUPS = Object.keys(TRIGGER_GROUPS) as TriggerGroup[];
export const ALL = "all";
export type FilterRow = { group: TriggerGroup; event: SubscribableTrigger | typeof ALL };

/** What a new webhook starts with: bookings made, cancelled and moved. */
export const DEFAULT_TRIGGERS: readonly SubscribableTrigger[] = [
  "BOOKING_CREATED",
  "BOOKING_CANCELLED",
  "BOOKING_RESCHEDULED",
];

const groupOf = (trigger: SubscribableTrigger): TriggerGroup =>
  GROUPS.find((g) => (TRIGGER_GROUPS[g] as readonly string[]).includes(trigger))!;

/** A group with every one of its events picked is one "All" row; otherwise one row per event, in the groups' order. */
export function rowsFromTriggers(triggers: readonly string[]): FilterRow[] {
  const picked = new Set(triggers);
  const rows: FilterRow[] = [];
  for (const group of GROUPS) {
    const events = TRIGGER_GROUPS[group] as readonly SubscribableTrigger[];
    if (events.length > 1 && events.every((e) => picked.has(e))) rows.push({ group, event: ALL });
    else for (const event of events) if (picked.has(event)) rows.push({ group, event });
  }
  return rows;
}

/** The rows as the triggers they cover, each once, in the payload's order. A row whose event is not of its group is ignored. */
export function triggersFromRows(rows: readonly FilterRow[]): SubscribableTrigger[] {
  const picked = new Set<SubscribableTrigger>();
  for (const row of rows) {
    const events = TRIGGER_GROUPS[row.group] as readonly SubscribableTrigger[] | undefined;
    if (!events) continue;
    if (row.event === ALL) events.forEach((e) => picked.add(e));
    else if (events.includes(row.event) && groupOf(row.event) === row.group) picked.add(row.event);
  }
  return SUBSCRIBABLE_TRIGGERS.filter((t) => picked.has(t));
}
