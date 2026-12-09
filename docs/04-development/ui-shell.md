# The app shell

Every signed-in page of Meetpad sits in one shell and follows the same four rules. Pages do not
choose their own chrome: the shell and two components (`PageFrame`, `PageHeader`) draw it, and
`tests/e2e/layout-rules.spec.ts` fails when a page breaks a rule.

```
┌──────────────┬───────────────────────────────────────────────────────────┐
│ Panel head   │ [≡] [icon] Place / level / level        [+ Primary] [⋮]  │  top bar, 48 px
│              ├───────────────────────────────────────────────────────────┤
│ nav          │ Tab  Tab  Tab                                   (end)    │  tab row, 40 px (optional)
│ (app,        ├───────────────────────────────────────────────────────────┤
│  Settings or │ ↕16                                                      │
│  the editor) │                                                           │
│              │ ↔16 content: list = full width │ form = ≤ 760 px  ↔16   │
│              │                                                           │
│ foot         │ [ note …                         Cancel   Save ]         │  save footer (forms)
└──────────────┴───────────────────────────────────────────────────────────┘
   256 px (64 px rail 1024–1279, drawer below 1024)
```

## 1. One app shell

`app/(dashboard)/layout.tsx` draws the shell once: the sidebar (`Panel`) on the left and the main
view (`[data-shell=main]`) beside it. From 1280 px the sidebar is 256 px wide; from 1024 to 1279 px
it is a 64 px rail of icons; below 1024 px it is a drawer opened from the top bar's menu button.
There is exactly one nav column on screen at any width. No page draws a second one.

## 2. Settings and the event type editor swap the sidebar

Inside `/settings` the sidebar *becomes* the Settings nav (`PanelBody` in
`features/dashboard/components/app-nav.tsx`): its first row is **Back to Meetpad** (to Home), then
the Settings sections in their groups (Personal; Organization for an admin). The app nav and its
Settings foot are not drawn. Leaving Settings brings the app nav back. On a phone the drawer shows
the same Settings nav. Nothing in the page itself lists the Settings sections.

Which nav is shown follows the address (`inSettings`), so a link into Settings from anywhere swaps
it without the page doing anything.

The **event type editor** takes the sidebar over the same way, at each of its section addresses
(`/event-types/<id>/<section>`, `/teams/<team>/event-types/<id>/<section>`): **Back to Event types**
(or back to the team) in the panel head, a search over the sections, the sections in their groups
(Setup; Booking experience; Policies; Automation), and **Help** at the foot. It is the `@nav`
parallel route slot of `app/(dashboard)/layout.tsx`, drawn by `PanelBody` only on an editor address
(`isEditorPath`), because a soft navigation keeps a slot's last page. A section holding an error
after a save gets a red dot. The sections, their groups and the redirects from the old `?section=`
links are in `features/event-types/editor/sections.ts`.

## 3. One content width system

Every page is wrapped in `PageFrame` (`components/shell/page-frame.tsx`) and names its kind:

| Kind   | For                                                        | Width                         | Gap between blocks |
| ------ | ---------------------------------------------------------- | ----------------------------- | ------------------ |
| `list` | tables, lists, calendars, the dashboard, log views         | the main view less 16 px each side | 16 px         |
| `form` | configuration and editors (settings, a schedule, a routing form) | one column, at most 760 px | 32 px              |
| `editor` | the event type editor (`EditorFrame`)                    | a 600 px settings column, the live preview beside it | 32 px |

Both kinds start **16 px in from the main view's left edge** at every width, and 16 px under the bars;
neither is ever centred, so the left edge does not move when going from a list to one of its items.
A page with tabs whose views differ (a team: lists, and its Settings tab: a form; a routing form:
questions as a form, responses as a list) picks the kind per view.

The `editor` kind (`features/event-types/editor/editor-frame.tsx`) is a settings column of 600 px
with its save footer at its own foot, and the live preview filling the rest, sticky under the top
bar: the booking page, the filled-in form (Booking form) or the confirmation page (Confirmation;
Reschedule & cancel). From 1120 px of main view both show; below that a **Settings | Preview** tab
row shows one at a time, and the settings column is a form's width. The preview is never squeezed.
The split is measured with a `ResizeObserver`, not a container query: a container would become the
containing block of the shell's fixed sheets.

Tab rows (`ViewRow`, `ConfigTabs`, `SectionNav`) are full-width 40 px rows under the top bar with
8 px padding; the first tab's word lines up with the content's edge at 16 px. A form's save footer
(`SaveFooter`) is pinned to the bottom of the main view, full width.

## 4. One header pattern

`PageHeader` (`components/page-header.tsx`) is the top bar of every page (layout standard B):

- **Left:** the menu button (below 1024 px), the **icon and name of the sidebar row the page lights
  up** (inside Settings, the Settings section), then the levels below it as `/ level`. The icon and
  name come from the address (`placeAt` in `features/dashboard/nav.ts`), so they always match the
  sidebar and no page can leave them out. On a page below its place the place's name links back to
  its list (`placeHref` when the list is a tab). The title is 15 px semibold; levels are 15 px.
- **Right:** the page's actions: the one primary action (`PrimaryAction`, "+ Object") first, then
  the ⋮ menu (`TopBarMenu`) last. Save is never in the top bar; it is in the save footer.
- **Phone (below 600 px):** the levels fold into a back arrow to the last level that is a page; bar
  buttons show only their icons.

There is no list pane beside a page: an item opens as its own page (with levels in the top bar) or
in the side sheet. Configuration pages keep their own content look (`ConfigSection`, fields, the
danger zone) inside the `form` column.

**Section add buttons.** A page that holds several kinds of record (Settings > Access: single
sign-on providers and the blocklist; Settings > Integrations: webhooks, apps and delegations) has no
primary action for them in the top bar. Each `ConfigSection` that lists records instead gets its own
add button, `SectionAdd` ("+ Add provider"), passed as the section's `action`: it sits at the end of
the section heading's line, never at the section's foot or in its search row. The top bar keeps the
page's one primary action, when the page has one record kind of its own (Settings > Users:
"+ Invite").

## Writing a page

```tsx
<PageFrame
  kind="form"
  header={<PageHeader crumbs={[{ label: schedule.name }]} actions={<TopBarMenu … />} />}
  tabs={<SectionNav … />}        // optional
  footer={<SaveFooter … />}      // forms that save
  sheet={open && <ShellSheet … />}
>
  …
</PageFrame>
```

Settings pages use `SettingsFrame`, which is `PageFrame` with the header filled in (`kind` defaults
to `form`).

## Checking it

- `tests/e2e/layout-rules.spec.ts` opens every signed-in page of `tests/e2e/routes.ts` at 1440 and
  390 px and asserts one nav column (the Settings nav inside Settings, the editor's in the editor, in
  the drawer on a phone), the content's left edge and width for its kind (and the editor's preview
  beside it or behind its tab), a 48 px top bar flush with the main view, the icon and
  title of the lit sidebar row, and the actions at the right end with the primary action first.
  A new page goes into `routes.ts` with its kind.
- **Before every release**, take the contact sheets and look at every screen side by side:

  ```sh
  COMPARE_DIR=shots COMPARE_SET=all COMPARE_WIDTHS=390,1440 COMPARE_SCHEMES=light \
    npx playwright test tests/e2e/screens.spec.ts --project=chromium
  npx tsx scripts/screenshots/contact-sheet.ts shots sheets
  ```

  This writes one sheet per role (admin, manager, member, signed-out booker) with each screen at
  1440 and 390 px next to each other.
