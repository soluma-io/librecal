# ADR-0012: Insights from live SQL

Every insights figure is a SQL aggregate over `booking`, computed when the page or the CSV is requested; there is no warehouse and no new table.

Last updated: 2026-12-05

- **Status:** Accepted
- **Date:** 2026-12-05
- **Related:** INS-001, INS-002, INS-003, INS-004, TEAM-013, [ADR-0002](./0002-postgres-drizzle.md), [ADR-0011](./0011-round-robin-distribution.md)

## Context

Admins want to see how a team's bookings are going: totals against the previous period, bookings over time,
who takes the most and the least, no-shows, cancellation reasons, popular event types, the busiest weekday and
hour, and how round robin spreads the load. An instance for 5 to 50 people holds at most a few hundred thousand
bookings. The indexes `booking_organizer_start_idx` and `booking_event_type_start_idx` cover range scans, and
`booking_host_user_idx` covers lookups by host.

## Decision

1. **Live aggregates.** Each figure is one `count(*) FILTER (...)` or `GROUP BY` query. There is no
   materialized view, rollup table or cache. A new index or a rollup is added only when a measured instance
   needs it.
2. **Scope.** Without a team the scope is the viewer's own bookings, found through `booking_host` so that a
   booking moved to someone else (reassignment) counts for the new host and a collective booking counts for
   every host. With a team the viewer must be an admin or owner (`requireTeamRole`: members get FORBIDDEN,
   outsiders NOT_FOUND). The team's bookings are `teamBookingWhere`, which includes managed copies. A team
   request may narrow to one member of that team.
3. **Definitions.**
   - A booking counts in the period its `start_at` falls in, in the viewer's time zone.
   - *Booked* means status `accepted`. Pending, rejected and awaiting-payment bookings count only in *created*.
   - *Cancelled* means status `cancelled` and not `rescheduled`; a booking cancelled because it was moved is
     reported once, under *rescheduled*.
   - *Completed* is booked and ended by `now`, which the caller injects (the end of the range when absent).
   - *No-show* counts bookings with `host_no_show`, or with at least one attendee marked `no_show`.
   - *Reassigned* counts bookings with a `booking_reassignment` row.
4. **Time zones.** Day, week and month buckets use `date_trunc(bucket, start_at AT TIME ZONE tz)`, with weeks
   starting on Monday; weekday and hour use the same local time. The range is `[from 00:00, to + 1 day 00:00)`
   in the viewer's zone. The previous period is the same number of days directly before `from`.
5. **CSV.** `GET /api/insights/{kind}` returns one table per kind as `text/csv`, through the same scope check.
   Cell escaping, including the leading quote that neutralizes `=`, `+`, `-` and `@`, is the routing-forms export's.
6. **Limits.** A range is at most 731 days. Over-time returns only buckets that hold a booking; the page fills
   the gaps it draws. The cancellation-reason list is the top 10.

## Consequences

### Positive

- No new moving parts, and the numbers cannot drift from the bookings they describe.
- The authorization rule is the same one as the team bookings view.

### Negative

- Cost grows with the range. A test seeds 20,000 bookings and asserts through `EXPLAIN` that the team query
  uses `booking_event_type_start_idx` and the self query can use `booking_host_user_idx`; at that size a
  sequential scan is also cheap, so the self query is checked with sequential scans disabled.
- Round-robin weights show only for a single event type, where a weight is well defined.

### Follow-ups

- If a very large instance is slow, add a rollup table per day and host; the query functions are the only readers.

## Alternatives considered

| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| Nightly rollup table | Constant read cost | A new table, a job, stale numbers, a migration | Not needed at this size |
| External analytics store | Rich charts | Another service to run, data leaves the database | Against the self-host-first aim ([ADR-0003](./0003-self-host-first-single-app.md)) |
