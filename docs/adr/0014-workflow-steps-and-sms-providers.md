# ADR-0014: Workflow steps and SMS providers

A workflow becomes an ordered list of steps (email, SMS, webhook, delay, filter), and SMS goes through a small provider port.

Last updated: 2026-12-05

- **Status:** Accepted
- **Date:** 2026-12-05
- **Related:** NTF-005, NTF-009, [ADR-0002](./0002-postgres-drizzle.md), [ADR-0013](./0013-team-owned-schedules.md)

## Context

A workflow is one email today, with five triggers. Users want SMS, outgoing webhooks, delays and conditions in one
workflow, and workflows that start from a routing form submission. SMS needs a provider and a way to honour STOP replies.

## Decision

1. **Steps are rows.** `workflow_step` holds `position` (0 to 19), `kind` and a typed `config` jsonb. Each step runs as
   its own `workflow.run` job, so a retry repeats only the step that failed and a delay is a delayed job.
2. **SMS goes through an `SmsSender` port** with Twilio and generic-HTTP adapters, selected by `SMS_PROVIDER`. Opt-outs
   are kept locally in `sms_opt_out` (E.164 phone, source `inbound` or `provider`) as well as at the provider.
3. **Form triggers** (`form_submitted`, `form_submitted_no_booking`) scope a workflow to a routing form
   (`workflow.routing_form_id`) or a team. The checks `workflow_scope` and `workflow_trigger_scope` keep the scope and
   the trigger consistent. Four booking triggers are added as well: requested, rejected, no-show updated, reassigned.
4. **Webhook options** are columns on `webhook`: `custom_headers_sealed` (AES-GCM, webhook id as AAD) and
   `payload_template` (at most 10,000 characters).
5. **The legacy columns** `workflow.recipient`, `address`, `subject` and `body` stay for one release as a mirror of the
   first email step, then are dropped. The migration turns every existing workflow into one email step.

## Consequences

- Existing workflows keep sending the same email; the runtime change comes with the step runner.
- Old workflow code keeps working because the legacy columns and the `workflow_address_needed` check are unchanged.

## Alternatives considered

- **One job per workflow that loops over its steps.** A retry would repeat emails already sent.
- **Steps as one jsonb array on `workflow`.** It could not be indexed or migrated per step.
