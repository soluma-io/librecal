# Administration

Instance administrators manage the accounts on their LibreCal and how it looks. Only
administrators see the **Administration** group at the bottom of the sidebar, with two items:

- **Users**: every account, a page for each one, who can sign up, and whether two-factor sign-in is required.
- **Branding**: the app's name, logo, colors, emails and the home page.

**Last updated:** 2026-12-07

## Who is an administrator

- The first account created on an instance becomes its administrator.
- An administrator can make other accounts administrators on their page under **Users**.
- From the command line: `node cli.js create-admin <email>`.

## How saving works

The Administration pages save each setting as soon as you change it; there is no Save button. The
page says **Saved.** when it is done. A value that is refused (a color with too little contrast,
for example) stays in its field with the reason under it, and its tab is marked; your other
changes are still saved.

Changes apply immediately on the server you saved them on, and within about 15 seconds on other
replicas.

Addresses from older versions still work: `/admin` opens **Users**, `/admin/theme` and
`/admin/emails` open the matching **Branding** tabs, and `/admin/platform` opens **Users** →
**Sign-ups**.

## Users

**Users** has three tabs: **Users**, **Sign-ups** and **Security**.

### The account list

The **Users** tab lists everyone who can sign in, newest first, with their role, their status
(**Active**, **Unverified** or **Disabled**), when they joined and when they were last active.

- **Search** by name, email or username.
- **Filter** by role (administrators or members) and status (active or disabled).
- The quick filters **All**, **Administrators** and **Disabled** show how many accounts each has.
- Click an account to open its page. Your own account is marked **(you)** and has no page here:
  another administrator manages it.

### An account's page

Each account has its own page, with two tabs.

**Infos** shows the account's picture, name, username and email. These belong to the person and
can't be changed here; they change them in their own settings. Below them:

- **Role**: **Member** or **Administrator**. An administrator can open Administration. The change
  is saved at once and the account is signed out, so it applies right away.
- **Admin actions**:

| Action | What happens |
|---|---|
| **Disable account** | Asks first. The account can't sign in, is signed out everywhere, and can't be booked until it is enabled again. |
| **Enable account** | Undoes **Disable account**. |
| **Delete account** | Cancels the account's upcoming bookings (invitees are notified) and deletes the account with its schedules, event types and bookings permanently. Type the account's email to confirm. |

**Security** shows when the account was last active and when it joined. Disabling the account
ends every session.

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
  visitors whose browser asks for one LibreCal doesn't have; its server default is the
  `DEFAULT_LOCALE` environment variable, else English.

### Security

**Require two-factor** (off by default) sends every member without two-factor sign-in to its setup when they next open the app; the app's pages, and connecting a calendar, wait until it is on. The tab counts the active accounts that haven't set it up. Some things are outside it:

- Sign-ins through Google, Microsoft or single sign-on don't ask for the code; the provider's own second factor applies there. Members who only sign in that way are still asked to set it up, but the code protects their password and email-link sign-ins only. On an instance that signs in only through single sign-on, the switch has no effect.
- API keys created before you turned it on keep working. Revoke them if they must not.

On an account's page, the **Security** tab shows whether two-factor is on. **Reset two-factor** turns it off for someone who lost their authenticator app and backup codes, and signs them out everywhere; they set it up again at their next sign-in. You can't reset your own. If you are the only administrator and have lost your app and your codes, whoever runs the server resets it with `node cli.js reset-two-factor <email>` (see [Locked out of two-factor](../03-architecture/self-hosting.md#locked-out-of-two-factor)). Keep your backup codes somewhere safe, or make a second administrator.

## Branding

**Branding** has four tabs: **Identity**, **Theme**, **Emails** and **Pages**.

### Identity

- **App name** replaces "LibreCal" in the browser tab, on the home page and in emails.
- **Description** is used by search engines and link previews. Leave it blank for the default.
- **Credits** decides what the footer of booking, sign-in and dashboard pages says:
  - **Hide "Powered by LibreCal"** removes the attribution text.
  - **Hide the source code link** replaces the link with an **About** link. The `/about` page always
    offers the source code.
  - With both hidden, pages have no footer.
- **Logos and icons** are uploaded here and stored in the database. Choosing a file with **Upload**
  saves it at once; **Use default** puts LibreCal's back.
- In headers the logo is fitted into a box 30px tall and 128px wide: a square mark is shown 30px
  tall, a long wordmark smaller (a 6:1 logo about 20px tall). Upload it cropped tight to the
  artwork; the page adds the space around it.

| Image | Formats | Max size |
|---|---|---|
| Logo, logo for dark mode | PNG, JPEG, WebP, SVG | 1 MB |
| Favicon | ICO, PNG, SVG | 256 KB |
| Home screen icon | PNG (180×180) | 256 KB |

> **License note.** LibreCal is licensed under the AGPL-3.0. If your server runs a modified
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

- **Home page**: the **Home page headline** and **Home page text** a visitor sees at the site's
  address before signing in. Leave a field blank for the default.
- **Sign-in notice**: shown above the sign-in and sign-up forms, for example who to ask for an
  account.
