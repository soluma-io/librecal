# ADR-0011: Round-robin distribution

Round robin picks among free hosts by a deterministic ordering over load, priority and recency, with no randomness.

Last updated: 2026-12-05

- **Status:** Accepted
- **Date:** 2026-12-05
- **Related:** TEAM-005, TEAM-006, TEAM-015, [ADR-0002](./0002-postgres-drizzle.md)

## Context

Round robin used one rule: lowest weighted load, then priority, then fewest bookings, then user id. Teams
want a second ordering that puts priority first, a way to turn weights off, protection for a host who
joins part-way through a counting period, and a limit on how far ahead of the others one host may get.
The pick must stay explainable: every booking stores a one-sentence reason.

## Decision

1. **Two orderings.** `weighted_load` orders by load, then priority (higher first), then least recently
   booked. `priority_first` orders by priority, then load, then least recently booked.
2. **Defaults match today.** Weights on and `weighted_load` pick as before, except that the third key is
   now the least recent booking instead of the lowest count; the old function stays as
   `selectRoundRobinHostLegacy` until every caller has moved.
3. **Load.** With weights on, load is bookings divided by weight. With weights off, load is the raw
   booking count and weights are ignored.
4. **New-host credit.** A host added after the counting period started is credited
   `round(total x weight / sumWeights)` bookings. The credit counts for load only, so the newcomer is
   not flooded with work while the others catch up.
5. **Maximum lead.** `withinMaxLead` keeps the hosts whose load is at most the given number of bookings
   above the lowest candidate. Weighted load is expressed in bookings at the default weight (100) so the
   limit means the same thing with and without weights.
6. **Deterministic final tiebreak.** The last keys are least recently booked (never booked counts as
   oldest), then user id. Cal.com picks at random here; LibreCal does not.

## Why no randomness

A random pick cannot be reproduced, so the stored reason could not be checked and a test could not
assert on it. The same inputs must give the same host on every instance and in every retry. Over many
bookings the recency key already spreads equal hosts evenly, so randomness adds no fairness. The
function is pure and takes its candidates in any order: the result does not depend on input order.

## Consequences

- Counting (who counts, period start, basis) lives in a later task; this module only orders candidates.
- Hosts with equal keys alternate by recency, so a tie is not always resolved to the same user id.
