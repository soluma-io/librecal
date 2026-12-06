# Administration

Instance administrators customize how LibreCal looks and who can use it. Open **Administration**
in the sidebar (under **Instance**); only administrators see it.

**Last updated:** 2026-12-01

## Who is an administrator

- The first account created on an instance becomes its administrator.
- Administrators can make other accounts administrators under **Users**.
- From the command line: `node cli.js create-admin <email>`.

## Overview

Shows the number of accounts, active administrators and disabled accounts, and the sign-up mode in
effect. Each tile links to the matching page.

## Users

Search accounts by name, email or username, and filter by role or status.

| Action | What happens |
|---|---|
| **Make admin** / **Remove admin** | Changes the role. The account is signed out so the change applies at once. |
| **Disable** | The account can't sign in, is signed out everywhere, and its booking pages stop taking bookings. |
| **Enable** | Undoes **Disable**. |
| **Delete…** | Cancels the account's upcoming bookings (invitees are notified) and deletes the account and its data permanently. Type the account's email to confirm. |

Two rules keep the instance manageable:

- You can't remove your own access (demote, disable or delete yourself). Ask another administrator.
- The last active administrator can't be demoted, disabled or deleted. Make someone else an
  administrator first.

### Security

**Require two-factor** (off by default) sends every member without two-factor sign-in to its setup when they next open the app; the app's pages, and connecting a calendar, wait until it is on. The tab counts the active accounts that haven't set it up. Some things are outside it:

- Sign-ins through Google, Microsoft or single sign-on don't ask for the code; the provider's own second factor applies there. Members who only sign in that way are still asked to set it up, but the code protects their password and email-link sign-ins only. On an instance that signs in only through single sign-on, the switch has no effect.
- API keys created before you turned it on keep working. Revoke them if they must not.

On an account's page, the **Security** tab shows whether two-factor is on. **Reset two-factor** turns it off for someone who lost their authenticator app and backup codes, and signs them out everywhere; they set it up again at their next sign-in. You can't reset your own. If you are the only administrator and have lost your app and your codes, whoever runs the server resets it with `node cli.js reset-two-factor <email>` (see [Locked out of two-factor](../03-architecture/self-hosting.md#locked-out-of-two-factor)). Keep your backup codes somewhere safe, or make a second administrator.

## Branding

- **App name** replaces "LibreCal" in page titles, headers and emails.
- **Description** is used by search engines and link previews.
- **Footer**:
  - **Hide "Powered by LibreCal"** removes the attribution text.
  - **Hide the source code link** replaces the link with an **About** link. The `/about` page always
    offers the source code.
  - With both hidden, pages have no footer.
- **Logo and icons** are uploaded here and stored in the database. They take effect immediately;
  **Use default** removes an upload.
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

## Theme

- **Neutral base** is the gray family for text, borders and muted areas: Slate (the default), Gray,
  Zinc, Neutral or Stone, the base colors of shadcn/ui. Stone is slightly warm; Zinc and Neutral are
  close to plain gray.
- **Background** colors the page; **Surface** colors cards, menus and dialogs; **Sidebar** colors the
  dashboard's side panel and, on phones, its top bar and menu. Set them separately for light and dark
  mode, or leave them blank for the neutral base's colors. Without a surface color, cards stay white
  on a custom light background and sit a shade lighter than a custom dark one; without a sidebar
  color, the sidebar uses the surface color.
- Borders, muted areas and secondary text are derived from the background and surface, tinted by the
  neutral base. With a sidebar color, the sidebar's selected item takes the surface color, like a
  card on it. Secondary text and link colors are adjusted until they read on all of them. A
  background, surface or sidebar on which the text, error or confirmation colors would fall below
  4.5:1 contrast is refused.
- **Primary** colors buttons and focus rings; **Highlight** colors badges, links and progress. Set
  them separately for light and dark mode, or leave a field blank for the default.
- Text on these colors is chosen automatically for readability. A color too close to the page
  background, the surface or the sidebar is refused (it needs 3:1 contrast).
- The previews show each mode's sidebar, page, a card, a button, a badge, a link and muted text, with
  the contrast of the button and the muted text.
- **Corner radius** rounds buttons, inputs and cards.
- **Default color mode** applies to visitors who haven't picked one. Signed-in people keep their own
  setting.
- A team's brand color and an embed's `brand` parameter still win on their booking pages.
- The theme reaches every page: the dashboard, booking pages, embeds (also those with
  `theme=light` or `theme=dark`), sign-in and this admin area. Emails keep their own light look;
  their button color is set under **Emails**.

## Emails

- **Button color** for the call-to-action buttons (it needs 3:1 contrast with white).
- **Footer text** replaces the "Sent by …" line at the bottom of every email.
- Emails show the logo from **Branding** when it is a PNG, JPEG or WebP. Email apps don't display
  SVG, so an SVG logo is left out.

## Platform

- **Who can create an account**: **Server default** follows the `SIGNUP_MODE` environment variable;
  the other choices override it. The first account can always be created, and people who sign in
  through the instance's single sign-on provider (`OIDC_*` variables) always get an account.
- **Hide "Continue with Google/Microsoft"** hides a configured sign-in button. To turn a provider off
  completely, remove its credentials from the server environment.
- **Home page headline and text**, and a **sign-in notice** shown above the sign-in and sign-up forms.
- **New account defaults**: time zone, first day of the week and time format for accounts created
  from now on. People can change them in their own settings.

Changes apply immediately on the server you saved them on, and within about 15 seconds on other
replicas.
