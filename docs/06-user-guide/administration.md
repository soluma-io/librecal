# Administration

A Meetpad server is one organization. Its administrators set it up and run it: the teams and who
manages them, the accounts, how the app looks, and what it sends to other services. Only
administrators see the **Administration** group in the sidebar, with five items:

- **Teams**: every team, who is in it and who manages it.
- **Users**: every account, a page for each one, who can sign up, and whether two-factor sign-in is required.
- **Branding**: the app's name, logo, colors, emails and the landing page.
- **Integrations**: the webhooks that send bookings to other services, and the apps that use the API.
- **Security**: the audit log of sign-ins and administrative changes.

**Last updated:** 2026-12-07

## Who is an administrator

A server has two roles, shown as **Admin** and **Member**.

- The first account created on an instance becomes its administrator.
- An administrator can make other accounts administrators on their page under **Users**.
- From the command line: `node cli.js create-admin <email>`.

An administrator does not need to be in a team to change it. Members change only what is theirs:
their settings, calendars, availability, their own event types and routing forms, and the bookings
they host. A member (or an administrator) who manages a team also runs that team's event types,
schedules, routing forms, workflows, attributes and limits (see [Teams](./teams.md)).

## How saving works

The Administration pages save each setting as soon as you change it; there is no Save button. The
page says **Saved.** when it is done. A value that is refused (a color with too little contrast,
for example) stays in its field with the reason under it, and its tab is marked; your other
changes are still saved.

Changes apply immediately on the server you saved them on, and within about 15 seconds on other
replicas.

Addresses from older versions still work: `/admin` opens **Users**, `/admin/theme` and
`/admin/emails` open the matching **Branding** tabs, and `/admin/platform` opens **Users** →
**Sign-ups**. `/dashboard` opens **Home** (`/home`), `/settings/profile` opens **Settings**
(`/settings`) and `/settings/calendars` opens **Calendars** (`/calendars`). The old personal pages
`/settings/webhooks`, `/settings/apps` and `/settings/connect/...` are gone: webhooks and apps are
now set up under **Integrations**, and those addresses open the **Integrations** tab of each
person's **Settings** (`/settings?tab=integrations`), which lists them read only. The redirects
are temporary and keep the query string. API paths did not change.

## Teams

**Teams** lists every team on the server with **Name** (and its URL), **Members**, **Managers**,
**Event types** and **Private**. **Search** finds a team by name or URL. **New team** in the top bar
creates one; it starts with nobody in it. Click a team to open its page, where you add people, make
managers, invite by email, link or CSV file, and change everything about the team, without joining
it. See [Teams](./teams.md) for the team page.

## Users

**Users** has three tabs: **Users**, **Sign-ups** and **Security**.

### The account list

The **Users** tab lists everyone who can sign in, newest first, with their role (**Admin** or
**Member**), their status
(**Active**, **Unverified** or **Disabled**), when they joined and when they were last active.

- **Search** by name, email or username.
- **Filter** by role (**Admin** or **Member**) and status (active or disabled).
- The quick filters **All**, **Admins** and **Disabled** show how many accounts each has.
- Click an account to open its page. Your own account is marked **(you)** and has no page here:
  another administrator manages it.

### An account's page

Each account has its own page, with three tabs: **Infos**, **Security** and **Teams**.

**Infos** shows the account's picture, name, username and email. These belong to the person and
can't be changed here; they change them in their own settings. Below them:

- **Role**: **Member** or **Admin**. An admin can open Administration and change any team. The
  change is saved at once and the account is signed out, so it applies right away.
- **Admin actions**:

| Action | What happens |
|---|---|
| **Disable account** | Asks first. The account can't sign in, is signed out everywhere, and can't be booked until it is enabled again. |
| **Enable account** | Undoes **Disable account**. |
| **Delete account** | Cancels the account's upcoming bookings (invitees are notified) and deletes the account with its schedules, event types and bookings permanently. Type the account's email to confirm. |

**Security** shows when the account was last active and when it joined. Disabling the account
ends every session, and no app can act for it any more.

**Teams** lists the teams the person is in, with a check where they are a manager. Click a team to
open it; who is in it and who manages it are set on its **Members** tab.

Two rules keep the instance manageable:

- You can't remove your own access (demote, disable or delete yourself). Ask another administrator.
- The last active administrator can't be demoted, disabled or deleted. Make someone else an
  administrator first.

### Sign-ups

- **Who can create an account**: **Server default** follows the `SIGNUP_MODE` environment
  variable (the choice shows which one it is); **Open to everyone**, **Invite only** and
  **Closed** override it. With **Invite only**, people a team invited can join with a sign-in
  link or with Google or Microsoft. The first account can always be created, and people who sign
  in through the instance's single sign-on provider (`OIDC_*` variables) always get an account.
  The section also shows how many accounts were created this month.
- **Sign-in options** (only when Google or Microsoft sign-in is set up on the server): **Hide
  "Continue with Google"** and **Hide "Continue with Microsoft"** hide a button on the sign-in
  page. To turn a provider off completely, remove its credentials from the server environment.
- **New account defaults**: time zone, first day of the week, time format and language for
  accounts created from now on. People can change their own later. The language is also used for
  visitors whose browser asks for one Meetpad doesn't have; its server default is the
  `DEFAULT_LOCALE` environment variable, else English.

### Security

**Require two-factor** (off by default) sends every member without two-factor sign-in to its setup when they next open the app; the app's pages, and connecting a calendar, wait until it is on. The tab counts the active accounts that haven't set it up. Some things are outside it:

- Sign-ins through Google, Microsoft or single sign-on don't ask for the code; the provider's own second factor applies there. Members who only sign in that way are still asked to set it up, but the code protects their password and email-link sign-ins only. On an instance that signs in only through single sign-on, the switch has no effect.
- Apps installed under **Integrations** act for people through the API without a second factor;
  the app's secret is the credential. Revoke an app if it must not.

On an account's page, the **Security** tab shows whether two-factor is on. **Reset two-factor** turns it off for someone who lost their authenticator app and backup codes, and signs them out everywhere; they set it up again at their next sign-in. You can't reset your own. If you are the only administrator and have lost your app and your codes, whoever runs the server resets it with `node cli.js reset-two-factor <email>` (see [Locked out of two-factor](../03-architecture/self-hosting.md#locked-out-of-two-factor)). Keep your backup codes somewhere safe, or make a second administrator.

## Branding

**Branding** has four tabs: **Identity**, **Theme**, **Emails** and **Pages**.

### Identity

- **App name** replaces "Meetpad" in the browser tab, on the landing page and in emails.
- **Description** is used by search engines and link previews. Leave it blank for the default.
- **Credits** decides what the footer of booking, sign-in and dashboard pages says:
  - **Hide "Powered by Meetpad"** removes the attribution text.
  - **Hide the source code link** replaces the link with an **About** link. The `/about` page always
    offers the source code.
  - With both hidden, pages have no footer.
- **Logos and icons** are uploaded here and stored in the database. Choosing a file with **Upload**
  saves it at once; **Use default** puts Meetpad's back.
- In headers the logo is fitted into a box 30px tall and 128px wide: a square mark is shown 30px
  tall, a long wordmark smaller (a 6:1 logo about 20px tall). Upload it cropped tight to the
  artwork; the page adds the space around it.

| Image | Formats | Max size |
|---|---|---|
| Logo, logo for dark mode | PNG, JPEG, WebP, SVG | 1 MB |
| Favicon | ICO, PNG, SVG | 256 KB |
| Home screen icon | PNG (180×180) | 256 KB |

> **License note.** Meetpad is licensed under the AGPL-3.0. If your server runs a modified
> version, section 13 requires you to offer its source code to everyone who uses it. Hiding the footer
> link is allowed because `/about` keeps the offer, but set the `SOURCE_URL` environment variable to
> your fork.

### Theme

- **Neutral base** is the gray family for text, borders and muted areas: Slate (the default), Gray,
  Zinc, Neutral or Stone, the base colors of shadcn/ui. Stone is slightly warm; Zinc and Neutral are
  close to plain gray.
- **Surfaces**: **Background** colors the page; **Surface** colors cards, menus and dialogs;
  **Sidebar** colors the dashboard's side panel and, on phones, its top bar and menu. Set them
  separately for light and dark mode, or leave them blank for the neutral base's colors. Without a
  surface color, cards stay white on a custom light background and sit a shade lighter than a
  custom dark one; without a sidebar color, the sidebar uses the surface color.
- Borders, muted areas and secondary text are derived from the background and surface, tinted by the
  neutral base. With a sidebar color, the sidebar's selected item takes the surface color, like a
  card on it. Secondary text and link colors are adjusted until they read on all of them. A
  background, surface or sidebar on which the text, error or confirmation colors would fall below
  4.5:1 contrast is refused.
- **Colors**: **Primary** colors buttons and focus rings; **Highlight** colors badges, links and
  progress. Set them separately for light and dark mode, or leave a field blank for the default.
- Text on these colors is chosen automatically for readability. A color too close to the page
  background, the surface or the sidebar is refused (it needs 3:1 contrast).
- The previews show each mode's sidebar, page, a card, a button, a badge, a link and muted text, with
  the contrast of the button and the muted text.
- **Corner radius** rounds buttons, inputs and cards.
- **Default color mode** applies to visitors who haven't picked one. Signed-in people keep their own
  setting.
- A team's brand color and an embed's `brand` parameter still win on their booking pages.
- The theme reaches every page: the dashboard, booking pages, embeds (also those with
  `theme=light` or `theme=dark`), sign-in and Administration. Emails keep their own light look;
  their button color is set under **Emails**.

### Emails

- **Button color** for the buttons in every email (it needs 3:1 contrast with white).
- **Footer text** replaces the "Sent by …" line at the bottom of every email. Leave it blank for
  the default.
- **Preview** shows a booking email with your settings.
- Emails show the logo from **Identity** when it is a PNG, JPEG or WebP. Email apps don't display
  SVG, so an SVG logo is left out.

### Pages

- **Landing page**: the **Landing page headline** and **Landing page text** a visitor sees at the
  site's address before signing in. Leave a field blank for the default.
- **Sign-in notice**: shown above the sign-in and sign-up forms, for example who to ask for an
  account.

## Integrations

**Integrations** has two tabs: **Webhooks** and **Apps**. Only administrators set them up; each
member sees under **Settings**, tab **Integrations**, which apps may act for them and which webhooks
receive their bookings.

### Webhooks

A webhook sends a signed POST request to an address when bookings change or routing forms are
submitted, for example to a CRM or a chat. The **Webhooks** tab lists every webhook with its
**Endpoint**, **Scope**, **Status** (**Active**, **Paused** or **Failing**) and **Last delivery**.
**Search** finds one by address or scope; the scope chips (**All**, **Organization**, **Teams**,
**People**, **Event types**) and **Filter** narrow the list, down to one team, person or event type.

To add one, click **Create webhook** at the foot of the list. The webhook's page opens:

1. **Endpoint URL**: where requests go. It must be a public https:// address, unless the server
   allows private addresses (`WEBHOOK_ALLOW_PRIVATE`).
2. **Scope**: whose bookings it receives. Nothing is picked at first:
   - **Every booking on this server** (Organization): every booking, routing form response and
     out-of-office entry.
   - **A team's bookings**: bookings of the team's event types and of members' copies of its
     managed event types, and responses to the team's routing forms.
   - **One person's bookings**: bookings of the person's own event types and responses to their own
     routing forms. A booking of a team event type goes to the team's webhooks, not the host's.
   - **One event type's bookings**: bookings of that event type (and of the copies of a managed
     one).
3. **Filters**: the events it sends. Each row picks a subject (**Bookings**, **Meetings**,
   **Routing forms**, **Out of office**) and one event, or **All**. A new webhook starts with
   booking created, cancelled and rescheduled.
4. **Active** is on: turn it off to pause deliveries.
5. Click **Save** in the top bar (it stays disabled until the URL, a scope and a filter are set).
   The **Signing secret** shows once: copy it, your receiver needs it to check requests.

Click a webhook in the list to open its page again. There you change it and click **Save**, roll
the signing secret (**Roll secret**: the old one stops working at once), **Send test**, read the
**Deliveries** (all or failed only, and retry a failed one from its row) and, under **Danger zone**,
delete it. A team's **Settings** tab links to its webhooks. See
[Webhooks](./embedding-and-integrations.md#webhooks) for payloads and retries.

### Apps

An app is another service that uses Meetpad's API for the people on this server, such as a
webmail that shows bookings and booking links. You install it once; nobody else connects anything.

1. On the **Apps** tab, click **Install app** at the foot of the list.
2. Enter the **App name** (shown here and in each person's Settings).
3. Under **Scopes**, tick what the app may do. Nothing is ticked at first, and **Install** stays
   disabled until you tick one.
4. Click **Install**. The app's secret shows once: copy it now and enter it in the app's
   server-side settings. Meetpad keeps only its hash.

An app acts for one person at a time, named in each request, with that person's rights and never
with administrator rights, even when it acts for an administrator. It can act for every active
account. Each person's **Settings**, tab **Integrations**, lists it with when it last acted for them.

The list shows each app's **Name**, **Scopes** and **Last used**. Click one to open its page:

- **People**: whom the app has acted for, and when it last did.
- **Recent writes**: the latest 100 changes it made (time, person, request, status). They are kept
  for 90 days.
- **Rotate secret** gives the app a new secret. The old one stops working at once, so the app stops
  working until its new secret is entered where it is configured.
- **Revoke** stops the app for good.

Disabling an account stops every app from acting for it.

## Security

Administration > **Security** gathers what protects the server. Its first tab is the audit log.

### Audit log

The audit log lists who signed in and who changed something that matters, newest first, with the
time in your time zone, the action, the person who did it, what it was done to and the address it
came from. Point at an address to see the browser it came from. It records:

- every sign-in, with how (password, email link, Google, Microsoft, single sign-on, or a two-factor
  code that completed it); refused password sign-ins, with the email that was typed; sign-outs;
- two-factor turned on or off, and resets by an administrator or the operator's command;
- role changes, accounts disabled, enabled or deleted, and invitations;
- teams created, changed or deleted, members added or removed, managers marked;
- apps installed, their secret rotated or revoked; webhooks created, changed or deleted;
- which settings changed under Branding and Users (the names of the settings, not their values);
- bookings moved to another host, and out-of-office entries a manager set for someone.

It never holds passwords, codes, secrets or tokens. Reading pages and listing bookings are not
recorded, nor are people's changes to their own schedules and event types.

Filter the list with **Action** (one action, or a whole group such as "All sign-in events"),
**Person**, **From** and **To** (dates in your time zone), and the search field (names and email
addresses of the person or the target). **Clear filters** shows everything again. Fifty events show
at a time: **Older events** goes further back, **Newest events** returns to the top.
**Download CSV** saves the filtered list (up to 10,000 events) with every field, times in UTC.

Nobody can change or delete an event, administrators included: the database refuses it. Events stay
after the person in them is deleted, with the name and email they had. Meetpad never deletes old
events by itself; whoever runs the server can prune them deliberately (see
[ADR-0017](../adr/0017-audit-log.md)). The log holds names, email addresses and IP addresses of
everyone who signs in, so mention it in your privacy notice.

