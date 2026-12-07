# User Guide

How to use LibreCal to schedule meetings with your team and the world.

**Last updated:** 2026-12-06

This guide is for the people who use LibreCal day to day: hosts, team admins and instance
administrators. It names the buttons and menus as they appear on screen.

## Getting started

Start here if you're new to LibreCal: [Getting started](./getting-started.md) covers account setup, email verification, and your public booking page.

## Finding your way around

- The **sidebar** on the left lists **Home**, **Bookings**, **Event types**, **Availability**,
  **Teams** and **Routing forms**, then **Integrations** (**Calendars**, **Webhooks**, **Connected
  apps**) and, for administrators, **Administration**. On a phone it opens from the top bar.
- The **account menu** is your email address at the top of the sidebar: your booking page,
  **Settings**, the theme and **Sign out**.
- Each page has a **top bar** with its main action (such as **New event type** or **Save**) and a
  **⋮** menu with the others. Lists have a ⋮ menu on each row.
- Opening an item in a list (a booking, a webhook, a workflow) often shows it in a **sheet** beside
  the list, with its action in the sheet's footer.
- Settings pages (your **Settings**, a team's **Settings** tab, **Administration**) save each change
  as you make it and say **Saved.**; editors (event types, schedules, routing forms) have a **Save**
  button in the top bar.

## Key concepts

- **Availability** - When you accept bookings, defined by schedules (weekly working hours) and date overrides. See [Availability](./availability.md).
- **Event types** - Bookable meeting templates, such as "30-minute intro" or "1-hour consultation". See [Event types](./event-types.md).
- **Bookings** - Meetings booked through your event types. View, accept, cancel them, or ask the invitee to pick a new time. See [Bookings](./bookings.md).
- **Calendars** - Connect Google Calendar, Microsoft 365 / Outlook, a CalDAV calendar or an ICS feed to block availability when you're busy elsewhere. See [Calendars](./calendars.md).
- **Teams** - Work with colleagues using collective (everyone attends), round-robin (one host per booking) or managed event types. See [Teams](./teams.md).
- **Routing forms** - Ask qualifying questions and send visitors to the right event type, an external URL or a message. See [Routing forms](./routing-forms.md).

## Common tasks

- [How do I publish my booking page?](./getting-started.md#publish-your-booking-page) — Verify your email, choose a username and create an event type.
- [How do I set my working hours?](./availability.md#create-or-edit-a-schedule) — Define a schedule with weekly hours.
- [How do I block time off?](./availability.md#add-a-date-override) — Add a date override for holidays or unexpected closures.
- [How do I set up a meeting link (Zoom, Google Meet, Microsoft Teams)?](./event-types.md#add-a-location) — Add a location to the event type.
- [Can I limit how many times I'm booked per week?](./event-types.md#set-booking-and-duration-limits) — Yes, with booking frequency and total booked time limits.
- [How do I know why no slots are showing?](./availability.md#troubleshoot-your-availability) — Use the troubleshooter to see every possible start time of a day and why it is or isn't available.
- [Can multiple people be booked at once (group events)?](./event-types.md#enable-seats) — Yes, with seats.
- [How do I require approval before bookings are confirmed?](./event-types.md#require-confirmation) — Turn on **Requires confirmation** on an event type.
- [How do I connect my calendar?](./calendars.md#connect-a-calendar) — Click **Connect calendar** on the **Calendars** page.
- [How do I invite a colleague to my team?](./teams.md#invite-team-members) — **Invite** on the team's **Members** tab.
- [How do I ask an invitee to pick a new time?](./bookings.md#manage-upcoming-bookings) — **Reschedule** in the booking's ⋮ menu.

## Integrations & references

- **Embedding** - Place your booking page on your own website. See [Embedding and integrations](./embedding-and-integrations.md).
- **Webhooks** - Receive notifications when bookings happen. See [Webhooks](./embedding-and-integrations.md#webhooks) and the [webhook reference](../03-architecture/api-and-webhooks.md#webhooks).
- **Connected apps** - Apps you allow can read and change your bookings and event types through the REST API. See [Connected apps](./embedding-and-integrations.md#connected-apps).
- **Administration** - Instance admins manage accounts and sign-ups under **Users**, and the app's name, logo, colors, emails and home page under **Branding**. See [Administration](./administration.md).
- **Self-hosting** - Run LibreCal on your own infrastructure. See the [Self-hosting guide](../03-architecture/self-hosting.md).

## Need help?

Check the [troubleshooter](./availability.md#troubleshoot-your-availability) first — it explains why slots are or aren't available.

For problems with signing in, email delivery or a provider that isn't offered, ask your LibreCal administrator. Administrators find the technical details in the self-hosting guide and the webhook reference.
