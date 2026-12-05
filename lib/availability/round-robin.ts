/**
 * Round-robin host selection (TEAM-005/006). Among the pool hosts free for the slot, pick:
 *
 * 1. the lowest weighted load — recent bookings ÷ weight — so bookings end up proportional to
 *    the weights over time;
 * 2. then the highest priority (the tiebreaker);
 * 3. then the fewest recent bookings;
 * 4. then the user id, so the choice is deterministic.
 *
 * The reason is a short sentence stored on the booking ("why did Alice get this?").
 */

export const PRIORITY_LABELS = ["lowest", "low", "medium", "high", "highest"] as const;

export interface RoundRobinCandidate {
  readonly userId: string;
  readonly name: string;
  /** 1…1000, default 100. */
  readonly weight: number;
  /** 0 lowest … 4 highest. */
  readonly priority: number;
  /** Active bookings of this event type in the recent window. */
  readonly recentBookings: number;
  /** Latest booking time in ms; null = never. Used by {@link selectRoundRobinHost}. */
  readonly lastBookedAt?: number | null;
  /** New-host credit, added to recentBookings for load only. */
  readonly creditedBookings?: number;
}

export interface RoundRobinChoice {
  readonly userId: string;
  readonly reason: string;
}

const load = (c: RoundRobinCandidate) => c.recentBookings / Math.max(1, c.weight);

function compare(a: RoundRobinCandidate, b: RoundRobinCandidate): number {
  return load(a) - load(b) || b.priority - a.priority || a.recentBookings - b.recentBookings || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0);
}

function explain(chosen: RoundRobinCandidate, runnerUp: RoundRobinCandidate | undefined, windowDays: number): string {
  const count = `${chosen.recentBookings} booking${chosen.recentBookings === 1 ? "" : "s"} in the last ${windowDays} days`;
  if (!runnerUp) return `Only available host (${count}).`;
  if (load(chosen) < load(runnerUp)) {
    return `Lowest weighted load: ${count} at weight ${chosen.weight}, vs ${runnerUp.name} with ${runnerUp.recentBookings} at weight ${runnerUp.weight}.`;
  }
  if (chosen.priority > runnerUp.priority) {
    return `Tied on load with ${runnerUp.name}; higher priority (${PRIORITY_LABELS[chosen.priority]} vs ${PRIORITY_LABELS[runnerUp.priority]}).`;
  }
  if (chosen.recentBookings < runnerUp.recentBookings) return `Tied on load and priority with ${runnerUp.name}; fewer bookings (${count}).`;
  return `Tied with ${runnerUp.name} on load, priority and bookings; picked in a fixed order.`;
}

/** Today's behaviour; removed once every caller has moved to {@link selectRoundRobinHost}. */
export function selectRoundRobinHostLegacy(candidates: readonly RoundRobinCandidate[], windowDays: number): RoundRobinChoice | null {
  if (!candidates.length) return null;
  const [chosen, runnerUp] = candidates.toSorted(compare);
  return { userId: chosen.userId, reason: explain(chosen, runnerUp, windowDays) };
}

export interface RoundRobinOptions {
  readonly ordering: "weighted_load" | "priority_first";
  readonly weightsEnabled: boolean;
  /** "in the last 30 days" | "today" | "this week" | "this month" */
  readonly periodLabel: string;
}

const counted = (c: RoundRobinCandidate) => c.recentBookings + (c.creditedBookings ?? 0);

/** Load used for ordering: weighted (bookings per unit weight) or the raw count. Credit counts here only. */
const loadOf = (c: RoundRobinCandidate, weightsEnabled: boolean) => (weightsEnabled ? counted(c) / Math.max(1, c.weight) : counted(c));

/** Oldest first; never booked counts as oldest. */
const lastBooked = (c: RoundRobinCandidate) => c.lastBookedAt ?? Number.NEGATIVE_INFINITY;

const byId = (a: RoundRobinCandidate, b: RoundRobinCandidate) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0);
const cmpLoad = (w: boolean) => (a: RoundRobinCandidate, b: RoundRobinCandidate) => loadOf(a, w) - loadOf(b, w);
const cmpPriority = (a: RoundRobinCandidate, b: RoundRobinCandidate) => b.priority - a.priority;
const cmpRecent = (a: RoundRobinCandidate, b: RoundRobinCandidate) => (lastBooked(a) < lastBooked(b) ? -1 : lastBooked(a) > lastBooked(b) ? 1 : 0);

function comparator(o: RoundRobinOptions) {
  const load = cmpLoad(o.weightsEnabled);
  return o.ordering === "priority_first"
    ? (a: RoundRobinCandidate, b: RoundRobinCandidate) => cmpPriority(a, b) || load(a, b) || cmpRecent(a, b) || byId(a, b)
    : (a: RoundRobinCandidate, b: RoundRobinCandidate) => load(a, b) || cmpPriority(a, b) || cmpRecent(a, b) || byId(a, b);
}

function explainV2(chosen: RoundRobinCandidate, runnerUp: RoundRobinCandidate | undefined, o: RoundRobinOptions): string {
  const n = counted(chosen);
  const count = `${n} booking${n === 1 ? "" : "s"} ${o.periodLabel}`;
  if (!runnerUp) return `Only available host (${count}).`;
  const load = cmpLoad(o.weightsEnabled);
  const loadWord = o.weightsEnabled ? "weighted load" : "load";
  const vs = o.weightsEnabled ? `${counted(runnerUp)} at weight ${runnerUp.weight}` : `${counted(runnerUp)}`;
  const atWeight = o.weightsEnabled ? ` at weight ${chosen.weight}` : "";
  const tied = (what: string) => `Tied with ${runnerUp.name} on ${what}`;
  if (o.ordering === "priority_first") {
    if (chosen.priority > runnerUp.priority) return `Highest priority first: ${PRIORITY_LABELS[chosen.priority]} vs ${runnerUp.name} at ${PRIORITY_LABELS[runnerUp.priority]}.`;
    if (load(chosen, runnerUp) < 0) return `${tied("priority")}; lowest ${loadWord}: ${count}${atWeight}, vs ${vs}.`;
    if (cmpRecent(chosen, runnerUp) < 0) return `${tied(`priority and ${loadWord}`)}; booked least recently.`;
    return `${tied(`priority, ${loadWord} and last booking`)}; picked in a fixed order.`;
  }
  if (load(chosen, runnerUp) < 0) return `Lowest ${loadWord}: ${count}${atWeight}, vs ${runnerUp.name} with ${vs}.`;
  if (chosen.priority > runnerUp.priority) {
    return `Tied on ${loadWord} with ${runnerUp.name}; higher priority (${PRIORITY_LABELS[chosen.priority]} vs ${PRIORITY_LABELS[runnerUp.priority]}).`;
  }
  if (cmpRecent(chosen, runnerUp) < 0) return `Tied on ${loadWord} and priority with ${runnerUp.name}; booked least recently.`;
  return `${tied(`${loadWord}, priority and last booking`)}; picked in a fixed order.`;
}

/** Round-robin selection v2: deterministic, no randomness (see ADR-0011). */
export function selectRoundRobinHost(candidates: readonly RoundRobinCandidate[], options: RoundRobinOptions): RoundRobinChoice | null {
  if (!candidates.length) return null;
  const [chosen, runnerUp] = candidates.toSorted(comparator(options));
  return { userId: chosen.userId, reason: explainV2(chosen, runnerUp, options) };
}

/** Bookings credited to a host added mid-period: round(total x weight / sumWeights). */
export function newHostCredit(totalBookings: number, weight: number, sumWeights: number): number {
  if (sumWeights <= 0 || totalBookings <= 0) return 0;
  return Math.round((totalBookings * weight) / sumWeights);
}

/**
 * Hosts whose load is at most `maxLead` above the lowest load among the candidates. Load is the
 * raw count with weights off, else bookings at the default weight (100). `null` = no limit.
 */
export function withinMaxLead(candidates: readonly RoundRobinCandidate[], maxLead: number | null, weightsEnabled: boolean): Set<string> {
  if (maxLead === null || !candidates.length) return new Set(candidates.map((c) => c.userId));
  const scaled = (c: RoundRobinCandidate) => loadOf(c, weightsEnabled) * (weightsEnabled ? 100 : 1);
  const min = Math.min(...candidates.map(scaled));
  return new Set(candidates.filter((c) => scaled(c) - min <= maxLead + 1e-9).map((c) => c.userId));
}
