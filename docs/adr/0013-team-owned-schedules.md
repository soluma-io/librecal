# ADR-0013: Team-owned schedules

A team's common hours are `schedule` rows owned by the team, so the availability engine, the schedule editor and the date-override code stay as they are.

Last updated: 2026-12-05

- **Status:** Accepted
- **Date:** 2026-12-05
- **Related:** TEAM-016, TEAM-017, TEAM-018, [ADR-0002](./0002-postgres-drizzle.md), [ADR-0004](./0004-auth-better-auth.md)

## Context

Team admins want one set of working hours that applies to every host of a team event type, instead of each
member keeping theirs in step. The engine reads a `schedule` with its rules and date overrides. A parallel
"team schedule" model would need a second editor, a second override table and a second path in the engine.

## Decision

1. **Same table, second owner.** `schedule.user_id` becomes nullable and `schedule.team_id` is added, with
   cascade delete. The check `schedule_owner` requires `(user_id IS NULL) <> (team_id IS NULL)`, so a
   schedule has exactly one owner. Rules and date overrides hang off the schedule as before.
2. **Making `user_id` nullable is safe.** Every existing query filters by `userId`, so a team schedule never
   matches them. The partial unique index `schedule_one_default_per_user` is unchanged; a null `user_id`
   never collides in it.
3. **Limits live beside the owner.** `profile_settings` and `team` get `booking_limits` and
   `duration_limits` (`PeriodLimits`, default `{}`). Team limits apply to each host across the team's event
   types.
4. **Booker limit and selective hosts** are columns on `event_type`: `max_active_bookings_per_booker`
   (1 to 100 or null) and `allow_selective_hosts` (default false, opt-in).
5. **Two-factor sign-in** uses Better Auth's two-factor plugin tables: `two_factor` and
   `user.two_factor_enabled`.

## Consequences

- Code that lists a person's schedules is unchanged; code that handles a team schedule asks for `team_id`.
- Deleting a team deletes its schedules; event types that used one fall back through `ON DELETE SET NULL`.
- The migration only adds columns, tables and checks and relaxes one NOT NULL, so existing schedules are kept.
