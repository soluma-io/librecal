# Changelog

All notable changes to LibreCal are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). Upgrades within a major version are "pull the new
image and restart"; migrations run automatically (see
[self-hosting](docs/03-architecture/self-hosting.md#upgrades)).

## [Unreleased]

## [0.1.1] - 2026-12-04

### Fixed
- A host whose booking is already written to their own connected destination calendar no longer
  gets a second, tentative copy of the event: the host's "scheduled", "rescheduled" and
  "cancelled" emails leave out the `.ics` invitation in that case. Attendees, guests, collective
  co-hosts and hosts whose calendar sync did not land keep the invitation.

## [0.1.0] - 2026-12-04

The first release of **LibreCal**: open scheduling with everything Cal.com does for scheduling, with
no team or paid restriction. LibreCal is based on OpenCalendar by Kudret Yılmaz, changed by Soluma
(see [NOTICE](https://github.com/soluma-io/librecal/blob/main/NOTICE)). It contains everything in OpenCalendar 1.3.1 plus the changes below.

**Why the version starts again at 0.1.0.** LibreCal is a new project with its own name, image and
releases, so it starts its own version line instead of continuing OpenCalendar's 1.x numbers,
which belong to OpenCalendar and would suggest an OpenCalendar release. 0.x also says that LibreCal's
own interfaces (the REST API and the additions below) may still change before 1.0. The OpenCalendar
releases that 0.1.0 builds on are kept below under [OpenCalendar releases](https://github.com/soluma-io/librecal/blob/main/CHANGELOG.md#opencalendar-releases).

### Renamed
- The project is now **LibreCal**. The default app name, page titles, sign-in and sign-up pages,
  the "Powered by LibreCal" footer, the About page, email footers and the default sender name in
  `.env.example` say LibreCal; an instance that set its own app name keeps it. The source link
  (`SOURCE_URL` default) points at https://github.com/soluma-io/librecal.
- The Docker image is `ghcr.io/soluma-io/librecal` (tags `0.1.0`, `0.1`, `0` and `latest`), with
  OCI title, description, source and license labels; the image also carries `LICENSE` and
  `NOTICE`. `docker-compose.yml` builds `librecal:local` unless `OPENCALENDAR_IMAGE` is set.
- Unchanged on purpose, so an OpenCalendar installation switches by changing only the image and so
  upstream fixes still apply: environment variable names (including `OPENCALENDAR_IMAGE`), database
  and user names, migrations, the npm package name, Prometheus metric names (`opencalendar_*`), the
  embed API (`window.OpenCalendar`, `data-opencalendar-*`, `opencalendar:*` events) and the webhook
  and email headers (`X-OpenCalendar-*`, `OpenCalendar-Webhooks/1`).

### Added
- **REST API, first part, and connected apps** (API-006, API-007, API-009, API-010, API-013).
  `/api/v1` answers in the documented `{ data, error, meta }` envelope with personal API keys
  (`Authorization: Bearer oc_live_...`, stored hashed, 120 requests a minute per key):
  `GET /me`, `GET /event-types` (with booking links), `POST /event-types/{id}/one-time-links`,
  `GET /bookings` (filters, cursor pages), `GET /bookings/{uid}`, `POST /bookings/{uid}/confirm`
  and `/reject`, and `DELETE /me/key`. An app gets a key without anyone copying it: it calls
  `POST /api/v1/connect`, sends the person to the link it gets back, and polls; the person signs
  in, sees what the app may do and presses **Allow** (the flow of Nextcloud's Login Flow v2, so
  credential stores that capture a key from a poll answer work as they are). **Settings →
  Connected apps** lists each app with what it may do and when it was last used, and disconnects
  it at once.
- **More for hosts in the REST API** (API-009): `POST /api/v1/bookings/{uid}/cancel` (with a
  reason the invitee sees), `/reschedule-request` (the invitee is emailed their link to pick a new
  time, BKG-010) and `/no-show` (BKG-013), all under `bookings:write`, with the same emails,
  calendar cleanup and webhooks as the dashboard. Each booking now says what can still be done with
  it (`actions`), whether a new time was asked for (`rescheduleRequest`), which booking it replaced
  when the invitee moved it (`rescheduledFrom`) and the host's own no-show mark. The consent page
  and Connected apps describe `bookings:write` as "Accept, decline and cancel bookings, ask for a
  new time, mark no-shows".
- **Meeting rooms through the API** (INT-018): with the own meeting server configured,
  `POST /api/v1/meetings` makes a room for an instant meeting or an event in someone's own
  calendar; `PATCH` moves it with its event and `DELETE` cancels it.
- **Booking emails name their booking** (INT-019) in an `X-OpenCalendar-Booking` header, so mail
  clients and their add-ons can show the booking next to the message.
- **Neutral surfaces in the instance theme** (ADM-011). Under Administration > Theme, admins pick a
  **neutral base** (Slate, the default, or Gray, Zinc, Neutral or Stone, shadcn/ui's base colors)
  and optionally exact **background**, **surface** (cards, menus, dialogs) and **sidebar** colors
  for light and dark mode; the sidebar follows the surface unless it has its own color. Borders,
  muted areas and secondary text are derived from them and checked for readability; colors the text
  can't be read on are refused. Applies to the dashboard, booking pages, embeds, sign-in and the
  admin area; the Settings theme tiles and the dark logo preview show the instance's own surfaces.
  The dashboard's sidebar now uses shadcn/ui's `--sidebar` tokens, which default to the card
  colors.
- **Calendars from the sign-in provider** (INT-017): when the OpenID Connect provider also serves
  calendars over CalDAV, set `OIDC_CALDAV_URL` (and add `offline_access` plus the provider's
  calendar scope to `OIDC_SCOPES`) and every sign-in connects the person's calendars there with
  the sign-in's OAuth tokens, no app password needed. It appears as "{OIDC_NAME} calendar" under
  **Settings → Calendars**; later sign-ins keep it working and repair it. Tokens are refreshed at
  the provider's discovered token endpoint, and only the calendar connection keeps a refresh
  token, so providers that rotate refresh tokens work. Removing the connection sticks until the
  person turns it on again. A sign-in never waits for or fails because of the calendar server.
- **Own meeting server as a location** (INT-016): set `MEETING_SERVER_URL`, `MEETING_SERVER_SECRET`
  and `MEETING_SERVER_NAME` and event types can offer it like Zoom. Each booking gets its own room,
  moved on reschedule and removed on cancel; the link goes into the calendar event and emails. New
  event types start with it when it is configured.
- **Single sign-on through an OpenID Connect provider** (AUTH-007): set `OIDC_ISSUER`,
  `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` (optionally `OIDC_NAME` and `OIDC_SCOPES`) and register
  `{APP_URL}/api/auth/callback/oidc` at the provider. A **Sign in with {OIDC_NAME}** button comes
  first on the sign-in and sign-up pages. Discovery, PKCE, nonce and ID-token signature checks are
  built in. People from the provider can create an account whatever the sign-up mode; the first
  account still becomes the administrator. A sign-in joins an account only through the provider's
  subject, never by email address: with several organisations in one provider, an address marked
  verified proves nothing. Each sign-in copies the person's name and picture from the provider;
  the account keeps its own email address.
- **Accounts hook for the identity provider** (AUTH-007): with `SOLUMA_HOOK_SECRET` set,
  `POST /api/soluma/v1/users/disable` and `/enable` with `{"sub": "<provider subject>"}` and that
  secret as Bearer token turn the account joined to that subject off (all its sessions end at
  once) or on again. Without the secret the endpoints answer 404; the last active administrator is
  never turned off.
- **Replies reach the other party** of a booking: booking, cancellation, request, decline, "pick a
  new time" and workflow emails carry `Reply-To` the host (on mail to the invitee and guests) or the
  booker (on mail to hosts), so mail can go out from a no-reply sender. Account emails, team
  invitations and calendar-error notices have none.
- `OIDC_ONLY=true` makes the provider the only way in: the sign-in and sign-up pages show just its
  button, and password sign-in and sign-up, email sign-in links, password resets and changes and
  Google/Microsoft sign-in are refused. Team invitation emails then tell people to sign in through
  the provider.

### Fixed
- The usernames `call`, `calls` and `meet` are reserved, so no booking page shadows a meeting
  server served under `/call` on the same host.
- Embeds with `theme=light` or `theme=dark` showed the built-in primary and highlight colors (and,
  with `theme=light`, the built-in corner radius) when the visitor's own color mode was the other
  one. They now use the instance theme.

### Changed
- The selected item in the dashboard navigation is marked with a thin gradient strip down its left
  edge.
- Uploaded logos are fitted into a box 30px tall and 128px wide in headers, instead of always
  being 30px tall (up to 180px wide). A square mark looks as before; a long wordmark no longer
  fills the whole header row (a 6:1 logo is now about 20px tall).
- When a Google, Microsoft or OIDC sign-in fails at the callback (for example a disabled account,
  or an address that can't be linked), you land back on the sign-in page with a message instead
  of a bare error page.
- Theme colors are also checked against the card surface: a primary or highlight color must reach
  3:1 against cards as well as the page, and link text derived from the highlight color must read on
  both. With the built-in surfaces this only affects dark-mode colors close to the limit.

### Upgrading
- Migration 0017 adds `profile_settings.calendar_from_sign_in` (on by default). Calendars from
  the sign-in provider stay off until `OIDC_CALDAV_URL` is set
  ([self-hosting](docs/03-architecture/self-hosting.md#calendars-from-the-sign-in-provider)).
- Migration 0016 adds the `meeting_server` location kind. Single sign-on stays off until the `OIDC_*` variables are set
  ([self-hosting](docs/03-architecture/self-hosting.md#single-sign-on-oidc)).
- The theme settings need no migration: they live in the existing `instance_settings.theme`
  column. Instances look as before until an admin picks a neutral base or a surface color.

### Upgrading from OpenCalendar
- Replace the image `ghcr.io/kudretyilmazz/opencalendar` with `ghcr.io/soluma-io/librecal:0.1.0`
  (or set `OPENCALENDAR_IMAGE` to it) and restart; migrations run on start as before. Nothing else
  needs to change. An instance that never set an app name now shows "LibreCal" instead of
  "OpenCalendar"; set **Administration → Branding → App name** to keep a name of your own.

## OpenCalendar releases

The releases below are OpenCalendar's, by Kudret Yılmaz, which LibreCal 0.1.0 is based on.

## [1.3.1] - 2026-11-04

### Fixed
- **Gmail showed "Unable to load event"** on booking confirmation emails when the destination
  calendar is Google, and the event reached the invitee's calendar only later. The Google event
  now carries the same iCalUID as the emailed invitation, so Gmail's invitation card loads it.

### Security
- Updated production dependencies with high/critical advisories: `next` 16.4.5, `undici` 8.12.3,
  plus `better-auth`, `zod` and transitive packages within their existing ranges.

### Upgrading
- No migrations. The fix applies to bookings created after the upgrade; existing Google events
  keep their current UID.

## [1.3.0] - 2026-10-01

### Added
- **Assign all team members** for collective and round-robin event types: everyone in the team
  hosts, including people who join later (added when they accept their invitation, removed when
  they leave).
- Team event types without hosts (which offer no times) are flagged on the event type page and the
  team page.
- Team bookings (collective and round robin) show a badge with the team's name on the dashboard
  home and the Bookings page, and the Bookings page has a **Team** filter (personal only, or one
  team). Who sees which booking is unchanged: hosts see the bookings they host.

### Changed
- Booking pages and embeds need much less scrolling. The layout follows the booking widget's own
  width instead of the window's, so popups and narrow host columns get the side-by-side calendar
  and times (with day cells capped in size) instead of a stretched calendar with the times pushed
  below it. On phones the event header is compact, the time zone and clock format fold into one
  line, the day's times show as a grid and scroll into view as soon as a day is picked.
- The booking form is shorter: guests and notes open from **Add guests** / **Add a note** (they
  stay open when prefilled), and on phones the confirm button stays at the bottom of the screen.
- Popup embeds fit their content instead of a fixed height (no empty space below short pages), and
  open full screen on phones with the close button inside the screen.
- **Request reschedule** on the Bookings page no longer cancels the booking. The invitee gets a
  "Please pick a new time" email with a link that opens the booking page in reschedule mode (their
  details filled in); the meeting keeps its time, marked **New time requested**, until they pick a
  new one. A confirmation dialog states that the email will be sent before anything goes out.
  Not offered for recurring series, seated events or event types with rescheduling turned off.

### Fixed
- Inline embeds now shrink when their content gets shorter (e.g. from the calendar to the booking
  form); before, the iframe could only grow and left an empty gap on the host page.
- Popup embeds opened from a partner site's own dialog (Radix, Headless UI and similar modal
  libraries) could not be tapped or clicked on phones: the popup inherited the host page's
  `body { pointer-events: none }` lock. The popup now always receives input, whatever the host
  page does.
- **Reschedule** and **Book again** on the booking confirmation page opened the organizer's
  personal URL for team (collective and round-robin) event types, which returned 404. They now
  open the team's booking page (`/team/{team}/{slug}`).

### Upgrading
- Migrations `0014_reschedule_request` and `0015_assign_all_team_members` run automatically and
  only add columns; existing bookings and team event types behave as before.
- Partner sites get the popup and inline embed fixes as soon as this version serves `embed.js`;
  no change is needed on their side.

## [1.2.0] - 2026-10-01

### Added
- Instance administration (ADM-009): an **Administration** area for instance admins, with an
  overview, and a users page to search and filter accounts, make or remove admins, disable, enable
  and delete accounts. Admins can't remove their own access and the last active admin is always
  kept.
- White-label branding (ADM-011), changeable without a redeploy:
  - App name and description in page titles, headers and emails; logo, dark-mode logo, favicon and
    home-screen icon uploads (stored in PostgreSQL).
  - Separate switches to hide "Powered by OpenCalendar" and the footer source link. A hidden
    source link is replaced by an **About** link; the new `/about` page always offers the source
    code (AGPL-3.0 section 13).
  - Theme: primary and highlight colors for light and dark mode, corner radius and the default
    color mode, with a live preview. Colors too close to the page background are refused.
  - Emails: button color and footer text; the logo is included when it is PNG, JPEG or WebP.
- Platform settings: a sign-up mode that overrides `SIGNUP_MODE`, home page and sign-in texts,
  hiding configured Google/Microsoft sign-in buttons, and defaults (time zone, week start, time
  format) for new accounts.

### Changed
- Text on team and embed brand colors is now chosen for contrast, so light brand colors stay
  readable on booking pages and routing forms.
- `about` is now a reserved username.

### Upgrading
- Migration `0013_instance_settings` runs automatically and adds two tables. Instances that aren't
  customized look and behave exactly as before; `SIGNUP_MODE` keeps applying until an admin picks
  another mode.

## [1.1.0] - 2026-09-30

### Changed
- The UI is built on shadcn/ui: dates use a calendar popover, times a slot picker, time zones a
  searchable list, confirmations a dialog; no browser-default form controls remain.
- A new dashboard home: today's and tomorrow's bookings with join, accept and decline, this week
  at a glance (meetings, requests, no-shows), your booking link, event types and working hours. New
  accounts get a setup checklist with progress and a one-click "use my time zone".
- Grouped sidebar navigation with icons and a count of bookings awaiting confirmation; a menu
  sheet on phones.
- Every dashboard page redesigned in the same language: event types (filters, search, weekly
  counts, on/off switch, actions menu, team event types), bookings (tab counts, date-range filter,
  rows grouped by day with expandable details; Upcoming now includes requests awaiting
  confirmation), availability (schedule switcher, week at a glance, copy hours to other days),
  settings (sectioned layout, theme tiles), calendars (per-calendar conflict switch and destination,
  connect dialogs), teams (cards with stats, members table), routing forms (response trend, latest
  responses, rules summary) and webhooks (health, delivery table with a failed filter).
- Destructive actions (delete schedule, team, event type, routing form, webhook, account; disconnect
  a calendar) ask for confirmation first.

### Added
- Embed builder: an **Embed** action on event types, the booking page, teams, team event types and
  routing forms opens a builder with inline, floating button, popup and email tabs, options (theme,
  brand color, layout, hide details, prefill, button), a live preview and copy-ready HTML, iframe or
  link code.
- Email embed: pick free times and paste them into an email (Gmail/Outlook/Apple Mail-safe HTML or
  plain text); each time opens the booking form on that time.
- Week and column layouts for booking pages and embeds, with a layout switcher for bookers, and
  `slot=` / `month=` booking link parameters.
- A Coolify template (`deploy/coolify/opencalendar.yaml`): paste it into a Docker Compose Empty
  resource, set SMTP and deploy; Coolify generates the secrets and the domain.

### Fixed
- Saving the schedule, event type, routing form, workflow or team forms no longer snaps checkboxes,
  switches and selects back to their first value on screen.

## [1.0.0] - 2026-09-29

First stable release: self-hostable scheduling with team features in the open core (AGPL-3.0).

### Scheduling
- Availability schedules with weekly hours, date overrides and several schedules per person; a
  pure, deterministic availability engine (time zones and DST, buffers, minimum notice, booking
  window, slot interval, limits, seats) and a troubleshooter that explains why a time is not
  offered.
- Event types: several durations, locations (in person, phone, link, Jitsi, Google Meet,
  Microsoft Teams, Zoom), booking questions with URL prefill and UTM capture, requires
  confirmation, seats, weekly/monthly recurring bookings, frequency and duration limits, hidden
  event types and single-use private links, redirect after booking, cancellation and reschedule
  policies, locked time zone, custom event names.
- Public booking pages with time-zone detection, slot holds while the form is filled in,
  double-booking protection in the database, reschedule and cancel links, accept/reject for
  pending requests, no-show marking.

### Calendars and video
- Google Calendar, Microsoft 365, CalDAV (iCloud, Fastmail, Nextcloud, …) and ICS feeds as
  conflict calendars, a destination calendar per person or event type, Google Meet, Teams and
  Zoom meeting links. Credentials are encrypted (AES-256-GCM, key rotation supported).

### Teams
- Teams with owner/admin/member roles, email invitations and a public team page.
- Collective and round-robin event types (weights, priority, fixed hosts, the reason for each
  assignment is stored), managed event types with locked fields, dynamic group links (opt-in),
  a team availability view, team workflows, and member removal that reassigns or cancels their
  future team bookings.
- Routing forms: builder, ordered AND/OR rules, mandatory fallback, prefill into booking
  questions, stored trace per submission with CSV export, embeddable and headless routing.

### Automation and integrations
- Email notifications with iCalendar attachments, email workflows and a default 24-hour
  reminder.
- Signed webhooks (HMAC-SHA256) for personal and team scopes, including routing-form submissions,
  with retries, an SSRF guard and a delivery log.
- Reminder workflows carry working cancel/reschedule links; event-type descriptions support a
  safe Markdown subset.
- Embed script (inline, popup, floating button) with `postMessage` events, auto-resize and a
  `frame-ancestors` allow-list.

### Operations and security
- `node cli.js migrate | rotate-keys | create-admin` for operators (encryption key rotation
  re-encrypts every stored secret).
- One Docker image (web, worker, CLI) and a `docker compose up -d` stack with PostgreSQL only
  (no Redis); runtime configuration; automatic, forward-only migrations; health endpoints
  (`/api/health/live` reports the version) and Prometheus metrics.
- Email + password, magic link, Google and Microsoft sign-in; account lockout and rate limits;
  per-request CSP nonces; optional self-hosted proof-of-work CAPTCHA (ALTCHA); account deletion.
- Every page links to the source code (AGPL-3.0 §13); set `SOURCE_URL` if you run a fork.

### Known limitations
See the verification notes and deviations per milestone in
[implementation steps](docs/04-development/implementation-steps.md) and the requirement status in
[traceability](docs/05-roadmap/traceability.md). In short:
- Google, Microsoft 365 and Zoom were verified with contract tests and fakes, not yet with live
  accounts; CalDAV was verified against a real server.
- Team event types have no seats, recurring series or single-use links; calendar events are
  written to the organizer's calendar only (co-hosts are invited); seated bookings and recurring
  series can't be rescheduled as a whole.
- No public REST API or API keys yet (planned, roadmap M5); webhooks and embeds are the
  integration points. Payments, insights and translations are also M5.
- No session list or password-change screen yet (password reset works and signs out everywhere).
