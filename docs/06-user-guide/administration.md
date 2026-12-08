# Administration

A Meetpad server is one organization. Its administrators set it up and run it: the teams and who
manages them, the accounts, how the app looks, and what it sends to other services. Only
administrators see:

- **Teams** in the sidebar: every team, who is in it and who manages it.
- The **Organization** group in **Settings**:
  - **Integrations**: the webhooks that send bookings to other services, and the apps that use the API.
  - **General**: the server's default language, and the time zone, week start and clock new accounts start with.
  - **Users**: every account, a page for each one, and invitations.
  - **Access**: who can sign up, which sign-in buttons show, and whether two-factor sign-in is required.
  - **Branding**: the app's name, logo, colors, emails and the landing page.

The server's Stripe account, which takes payments for paid event types, is set up under
**Settings > Payments**, a tab only administrators see (see [Payments](#payments)).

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

The Organization sections save each setting as soon as you change it; there is no Save button. The
page says **Saved.** when it is done. A value that is refused (a color with too little contrast,
for example) stays in its field with the reason under it, and its tab is marked; your other
changes are still saved.

Changes apply immediately on the server you saved them on, and within about 15 seconds on other
replicas.

Addresses from older versions still work, with their query strings:

| Old address | Opens |
|---|---|
| `/admin`, `/admin/users` | **Settings > Users** (`/settings/users`) |
| `/admin/users/<id>` | that account's page (`/settings/users/<id>`) |
| `/admin/users?tab=signups`, `?tab=security`, `/admin/platform` | **Settings > Access** |
| `/admin/teams` | **Teams** (`/teams`) |
| `/admin/branding`, `/admin/theme`, `/admin/emails` | **Settings > Branding** (and its tab) |
| `/admin/integrations/...` | **Settings > Integrations** (`/settings/integrations/...`) |
| `/settings?tab=region`, `?tab=appearance` | **Settings > Preferences** |
| `/settings?tab=security` | **Settings > Security** |
| `/settings?tab=integrations`, `/settings/webhooks`, `/settings/apps`, `/settings/connect/...` | **Settings > Integrations** |
| `/dashboard`, `/settings/profile`, `/settings/calendars` | **Home**, **Settings**, **Calendars** |

The redirects are temporary. API paths did not change.

## Teams

**Teams** in the sidebar lists every team on the server with **Name** (and its URL), **Members**, **Managers**,
**Event types** and **Private**. **Search** finds a team by name or URL. **+ Team** in the top bar
creates one; it starts with nobody in it. Click a team to open its page, where you add people, make
managers, invite by email, link or CSV file, and change everything about the team, without joining
it. See [Teams](./teams.md) for the team page.

## Users

**Settings > Users** lists the accounts, and the invitations that are still open.

### Invite people

**+ Invite** in the top bar opens a side panel: enter up to 20 email addresses and the role
(**Member** or **Admin**), then send. Each person gets an email asking them to sign in with
**Email me a sign-in link** at the sign-in page; that creates their account, even when **Access**
is set to **Invite only**, and gives it the role. An invitation lasts 14 days; inviting the same
address again renews it. Addresses that already have an account are refused. Someone who signs up
with a password instead keeps the role **Member**, even with an invitation; set their role on their
account's page. **Pending
invitations** under the accounts lists who hasn't joined yet (expired ones included), with
**Resend** and **Revoke**. To add someone to a team as well, invite them from the team's
**Members** tab.

### The account list

The list shows everyone who can sign in, newest first, with their role (**Admin** or
**Member**), their status
(**Active**, **Unverified** or **Disabled**), when they joined and when they were last active.

- **Search** by name, email or username.
- **Filter** by role (**Admin** or **Member**) and status (active or disabled).
- The quick filters **All**, **Admins** and **Disabled** show how many accounts each has.
- Click an account to open its page. Your own account is marked **(you)** and has no page here:
  another administrator manages it.

### An account's page

An account's page shows, on one page, its picture, name, email and username, whether it is active,
and when it joined and was last active. These belong to the person and can't be changed here; they
change them in their own Settings. Below them:

- **Role**: **Member** or **Admin**. An admin can open the Organization sections and change any
  team. The change is saved at once and the account is signed out, so it applies right away.
- **Teams**: the teams the person is in, with a check where they are a manager. Click a team to
  open it; who is in it and who manages it are set on its **Members** tab.
- **Two-factor**: whether it is on, and **Reset two-factor** (see [Access](#access)).
- **Admin actions**:

| Action | What happens |
|---|---|
| **Disable account** | Asks first. The account can't sign in, is signed out everywhere, no app can act for it, and it can't be booked until it is enabled again. |
| **Enable account** | Undoes **Disable account**. |
| **Delete account** | Cancels the account's upcoming bookings (invitees are notified) and deletes the account with its schedules, event types and bookings permanently. Type the account's email to confirm. |

Two rules keep the instance manageable:

- You can't remove your own access (demote, disable or delete yourself). Ask another administrator.
- The last active administrator can't be demoted, disabled or deleted. Make someone else an
  administrator first.

## General

- **Default language** is the language of new accounts, of the sign-in pages, and of visitors whose
  browser asks for one Meetpad doesn't have. Its server default is the `DEFAULT_LOCALE`
  environment variable, else English. Each person chooses their own under **Settings >
  Preferences**.
- **Time zone**, **First day of the week** and **Time format** for accounts created from now on.
  People can change their own later.

## Access

- **Who can create an account**: **Server default** follows the `SIGNUP_MODE` environment
  variable (the choice shows which one it is); **Open to everyone**, **Invite only** and
  **Closed** override it. With **Invite only**, people invited under **Users** or by a team can
  join with a sign-in link or with Google or Microsoft. The first account can always be created,
  and people who sign in through the instance's single sign-on provider (`OIDC_*` variables)
  always get an account. The section also shows how many accounts were created this month.
- **Sign-in options** (only when Google or Microsoft sign-in is set up on the server): **Hide
  "Continue with Google"** and **Hide "Continue with Microsoft"** hide a button on the sign-in
  page. To turn a provider off completely, remove its credentials from the server environment.
- **Require two-factor** (off by default) sends every member without two-factor sign-in to its setup when they next open the app; the app's pages, and connecting a calendar, wait until it is on. The section counts the active accounts that haven't set it up. Some things are outside it:
  - Sign-ins through Google, Microsoft or single sign-on don't ask for the code; the provider's own second factor applies there. Members who only sign in that way are still asked to set it up, but the code protects their password and email-link sign-ins only. On an instance that signs in only through single sign-on, the switch has no effect.
  - Apps installed under **Integrations** act for people through the API without a second factor;
    the app's secret is the credential. Revoke an app if it must not.

On an account's page, **Two-factor** shows whether it is on. **Reset two-factor** turns it off for someone who lost their authenticator app and backup codes, and signs them out everywhere; they set it up again at their next sign-in. You can't reset your own. If you are the only administrator and have lost your app and your codes, whoever runs the server resets it with `node cli.js reset-two-factor <email>` (see [Locked out of two-factor](../03-architecture/self-hosting.md#locked-out-of-two-factor)). Keep your backup codes somewhere safe, or make a second administrator.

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
  `theme=light` or `theme=dark`), sign-in and Settings. Emails keep their own light look;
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

**Settings > Integrations** has two tabs for administrators: **Webhooks** and **Apps**. Only
administrators set them up; each member sees under **Settings > Integrations** which apps may act for them and which webhooks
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
5. Click **Save** at the foot of the page (it stays disabled until the URL, a scope and a filter are set).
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
account. Each person's **Settings > Integrations** lists it with when it last acted for them.

The list shows each app's **Name**, **Scopes** and **Last used**. Click one to open its page:

- **People**: whom the app has acted for, and when it last did.
- **Recent writes**: the latest 100 changes it made (time, person, request, status). They are kept
  for 90 days.
- **Rotate secret** gives the app a new secret. The old one stops working at once, so the app stops
  working until its new secret is entered where it is configured.
- **Revoke** stops the app for good.

Disabling an account stops every app from acting for it.

## Payments

Event types can ask bookers to pay before their booking is confirmed (see
[Payment](./event-types.md#payment)). The money goes to one Stripe account for the whole server.
Administrators set it up under **Settings > Payments** (`/settings/payments`); other people don't
see this tab.

1. In the Stripe Dashboard, add a webhook endpoint. **Settings > Payments** shows its **Endpoint
   URL** (`{your Meetpad address}/api/payments/stripe/webhook`, with **Copy**) and the **Events to
   select**: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired` and `charge.refunded`.
   Stripe then shows the endpoint's signing secret (`whsec_…`).
   [Self-hosting](../03-architecture/self-hosting.md#taking-payments) has the details.
2. Click **Connect Stripe**, enter the **Secret key** (`sk_…`, from Developers > API keys in the
   Stripe Dashboard, or a restricted key `rk_…`) and the **Webhook signing secret** (`whsec_…`),
   and click **Save**.

The page then shows Stripe as **Connected**, in **Test mode** or **Live**, with only the last
characters of each key: Meetpad stores them encrypted and never shows them again. **Change keys**
replaces them; **Disconnect** removes them. Bookings already paid keep their payments, but paid
event types can't be booked until Stripe is connected again.

Start with **test mode** keys: bookers then pay with Stripe's test cards (such as
`4242 4242 4242 4242`) and no real money moves. When you switch to live keys, create the webhook
endpoint again in live mode, since it has its own signing secret.

If the server's operator set the keys in the environment (`STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET`), the page says they are set in the server environment; they are changed
there, followed by a restart.

How long an unpaid booking holds its time (15 minutes by default) is set by the operator with
`PAYMENT_HOLD_MINUTES`.
