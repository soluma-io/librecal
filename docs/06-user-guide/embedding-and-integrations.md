# Embedding and Integrations

Embed your booking page on other websites and get notified of bookings via webhooks.

## Embed your booking page

Place your LibreCal booking page on your own website inline, as a popup, or behind a floating button.

The embed works with your profile, an event type, a team page or team event type, a dynamic group link, or a routing form. Visitors can see your availability and book you without leaving your site.

### Get the code from the embed builder

The easiest way: open **Event types** and choose **Embed** in an event type's ⋮ menu. For your whole booking page, choose **Embed** in the account menu (your email address at the top of the sidebar). Team pages and team event types have **Embed** in their ⋮ menu, and a routing form has it on its **Share** tab.

The builder has a tab per embed type — **Inline**, **Floating button**, **Popup** and, for a single event type, **Email**. Pick the theme, brand color, layout (month, week or column), whether to hide the event details and optional prefill values; the live preview shows the real embed on a sample page. Then **Copy code** and paste it into your site. For sites that don't allow scripts, switch the inline code to **iframe** or a plain **Link**.

### Embed times in an email

In the builder's **Email** tab, pick up to 10 free times (browse the weeks, choose the time zone and 12/24-hour clock), add an optional message and click **Copy for email**, then paste into Gmail, Outlook or Apple Mail. Each time is a button that opens your booking page with that time already chosen; if someone else booked it in the meantime, the page opens that day and asks to pick another time. **Copy HTML** (or **Show HTML**) gives the raw source for email tools that take HTML.

The email is a snapshot: it lists the times free when you copied it.

### How to embed by hand

Add the embed script to your website HTML and a placeholder where the booking page should appear. Replace `https://cal.example.com` with your LibreCal address and `ada/intro` with `{username}/{event-slug}`:

```html
<div data-opencalendar-inline="ada/intro"></div>
<script src="https://cal.example.com/embed.js" defer></script>
```

The frame's height follows the booking page automatically.

**Embed modes:**
- **Inline** — `<div data-opencalendar-inline="ada/intro"></div>` shows the booking page inside your page.
- **Popup** — any element with `data-opencalendar-link="ada/intro"` (e.g., a button) opens the booking page in a dialog when clicked.
- **Floating button** — call `OpenCalendar.floatingButton({ calLink: "ada/intro" })` to show a "Book a meeting" button in the bottom-right corner (or `position: "bottom-left"`).

The link (`calLink`) can be `username`, `username/event-slug`, `team/team-slug` or `team/team-slug/event-slug`, `user1+user2/event-slug`, or `forms/form-id`.

### Customize the embed

Add a `data-opencalendar-config` attribute with JSON (or pass `config` in JavaScript), for example:

```html
<div data-opencalendar-inline="ada/intro" data-opencalendar-config='{"theme":"dark","brand":"#0f766e"}'></div>
```

Options include `theme` (`light`, `dark` or `auto`), `brand` (a hex color), `layout` (`month`, `week` or `column`), `hideDetails` (hides the event details column), prefill values such as `name`, `email`, `notes`, `duration`, `date` and booking question answers, and `utm_*` parameters.

### Booking links

Any booking link accepts `?layout=week` (or `month`, `column`), `?date=2026-10-02`, `?month=2026-10`, `?duration=45` and `?slot=` with an exact start time in UTC (for example `2026-10-02T07:00:00.000Z`), which opens the booking form on that time. Visitors can also switch between the month, week and column layouts themselves; on phones the page always uses the column layout.

Your website can also listen for events from the booking page, such as `bookingSuccessful`, with `OpenCalendar.on("bookingSuccessful", handler)`.

See the [Embeds reference](../03-architecture/embeds.md) for the JavaScript API, all options and events, auto-resize, and the framing policy.

## Webhooks

Receive HTTP notifications when bookings happen or routing forms are submitted. Use webhooks to, for example, sync bookings to your CRM or trigger internal workflows.

### Create a webhook

1. Click **Webhooks** in the sidebar (under **Integrations**), then **New webhook** in the top bar. A sheet opens.
2. Enter the **Endpoint URL** where you want to receive notifications. It must be a public https:// address (unless your administrator allows private addresses).
3. Under **Event types**, keep **All my event types** or choose one event type.
4. Choose the **Triggers**:
   - Booking created
   - Booking requested (needs confirmation)
   - Booking cancelled
   - Booking rescheduled
   - Booking rejected
   - No-show updated
   - Meeting ended
   - Routing form submitted
5. Click **Save**.
6. The sheet now shows the **Signing secret (shown once)**. Copy it with **Copy secret**; you need it to verify requests.

These webhooks cover your personal event types and routing forms. For team event types and team routing forms, team admins add webhooks on the team page under **Webhooks** → **New webhook**.

### Manage a webhook

The list shows each webhook with its triggers, its last delivery and an **Active** switch: turn it
off to pause deliveries, on to resume. Click a webhook to open its sheet, where you can:
- Change the endpoint, event types or triggers and click **Save**.
- In the ⋮ menu of the sheet's footer: **Send test** sends a test request; **Roll secret…** creates a new signing secret (the old one stops working immediately); **Delete…** removes the webhook.

### Webhook payloads

When an event happens, LibreCal sends a POST request with a JSON body to your URL. The body contains:
- `version` (currently `1`), a delivery `id`, the `trigger` (e.g., `BOOKING_CREATED`) and `createdAt`.
- `payload` — for bookings, the booking details (title, status, start and end, time zone, location, event type, organizer, attendees, answers to booking questions, UTM parameters, no-show flags). A rescheduled booking's payload is the new booking and includes `rescheduledFromUid`, the uid of the original booking.

Each request has these headers:
- `X-OpenCalendar-Event` — the trigger.
- `X-OpenCalendar-Delivery` — the delivery id.
- `X-OpenCalendar-Signature` — `t=<unix seconds>,v1=<signature>`, where the signature is the hex HMAC-SHA256 of `<t>.<raw body>` with your signing secret.

See the [webhook reference](../03-architecture/api-and-webhooks.md#webhooks) for payload schemas and signature verification.

### Retry and delivery log

A delivery succeeds when your endpoint answers with a 2xx status within 10 seconds. Redirects are not followed. If it fails, LibreCal retries automatically up to 10 times, with growing delays (starting at about a minute, and at most 6 hours apart). Deliveries to blocked addresses fail at once without retries.

Each webhook's sheet shows its **Recent deliveries**, and the **Deliveries** tab of the Webhooks page lists them for all your webhooks, with time, trigger, status, response code, latency and number of attempts. For a delivery that finally failed, **Retry** in its ⋮ menu sends it again.

### Troubleshooting webhooks

- **Signature mismatch** — Check you use the current signing secret (after **Roll secret**, only the new one works) and sign the raw request body.
- **Timeout** — Make sure your endpoint responds within 10 seconds.
- **Delivery log shows errors** — Check the response code and your endpoint's logs.

## Connected apps

Apps such as your mail can show your bookings and booking links, make meeting rooms for you, and
act on a booking the way you do here: accept or decline a request, cancel, ask the invitee for a
new time, mark a no-show.
You connect one from the app itself: it opens a page here that names the app and lists what it
will be able to do. Check that you just asked for it, then click **Allow**. You don't copy any key.

**Connected apps** in the sidebar (under **Integrations**) lists the apps you connected, when, what
each may do and when it was last used. **Disconnect** stops an app at once; it can ask again later.

## API access

Connected apps use the REST API at `/api/v1`: they can read and change bookings, event types,
schedules, teams and webhooks, within what you allowed when you connected them. The API describes
itself in an OpenAPI document at `/api/v1/openapi.json` (see the
[API reference](../03-architecture/api-and-webhooks.md#openapi)). Webhooks and embeds work as before.

## Third-party integrations

Currently, LibreCal integrates with:

- **Google Calendar** — Read busy times, add bookings, Google Meet links.
- **Microsoft 365 / Outlook** — Read busy times, add bookings, Microsoft Teams links.
- **CalDAV** (iCloud, Fastmail, Nextcloud and others) — Read busy times, add bookings.
- **ICS feeds** — Read busy times (read-only).
- **Zoom** — Create meeting links.
- **Jitsi Meet** — Create meeting links (no account needed).

Google, Microsoft and Zoom are available when your administrator has set them up. See [Calendars](./calendars.md) for connection instructions.

## Build custom integrations

Use webhooks to connect LibreCal to other systems. Example use cases:

- Sync bookings to a CRM.
- Create a ticket in your support tool when a booking is made.
- Post a message to your team chat when a routing form is submitted.

See the [webhook reference](../03-architecture/api-and-webhooks.md#webhooks) for payloads and signature verification.
