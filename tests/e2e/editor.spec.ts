import { expect, test } from "./fixtures";
import { configureProfile, createEventType, pickOption, signUpVerified, waitForHydration } from "./helpers";

/**
 * The event type editor (docs/04-development/ui-shell.md, kind `editor`): its own sidebar of grouped
 * sections, each at its own address; the top bar with Hidden and ⋮; the settings column with its Save
 * bar; the live preview beside it, or behind a tab on a phone.
 */

const GROUPS = {
  Setup: ["Basics", "Availability"],
  "Booking experience": ["Booking form", "Confirmation", "Appearance", "Payments & seats", "Recurring"],
  Policies: ["Limits & buffers", "Reschedule & cancel", "Privacy & security"],
  Automation: ["Apps", "Workflows", "Webhooks"],
};

test("the editor: its sidebar, sections at their own addresses, top bar, Save bar and preview", async ({ page }) => {
  test.setTimeout(90_000); // one long walk through the sections and both sheets
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Edda Editor", "editor");
  await configureProfile(page, `edda${Date.now().toString(36)}`, "Europe/Istanbul");

  // A new event type: a short page whose footer Save creates it (Save is never in the top bar).
  await page.goto("/event-types/new");
  await waitForHydration(page);
  const bar = page.locator('[data-shell="top-bar"]');
  const footer = page.locator("[data-shell=save-footer]");
  const save = footer.getByRole("button", { name: "Save" });
  await expect(footer.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/event-types");
  await expect(bar.getByRole("button", { name: /Save/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(1);
  await page.getByLabel("Title").fill("Onboarding");
  await save.click();
  // Saving opens the editor on Basics.
  await expect(page).toHaveURL(/\/event-types\/[^/]+\/basics$/);
  await waitForHydration(page);

  // The sidebar is the editor's: Back to Event types, a search, the grouped sections, Help. The app's nav is gone.
  const nav = page.getByRole("navigation", { name: "Event type settings" });
  await expect(page.locator("[data-shell=nav][data-nav=app]")).toHaveCount(0);
  await expect(page.locator("[data-shell=back-to-app]")).toHaveAttribute("href", "/event-types");
  for (const [group, names] of Object.entries(GROUPS)) {
    const rows = nav.getByRole("group", { name: group });
    await expect(rows.getByRole("link")).toHaveText(names);
  }
  await expect(page.locator("[data-shell=panel-foot]").getByRole("link", { name: "Help" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Basics" })).toHaveAttribute("aria-current", "page");

  // Top bar: the place, the event type, Hidden, then ⋮; no Save.
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText("Event types");
  await expect(bar).toContainText("Onboarding");
  await expect(bar.getByRole("switch", { name: "Hidden" })).not.toBeChecked();
  await expect(bar.getByRole("button", { name: /Save/ })).toHaveCount(0);
  await bar.getByRole("button", { name: "More actions" }).click();
  for (const item of ["Preview page", "Embed", "Copy link", "Duplicate", "Delete"]) {
    await expect(page.getByRole("menuitem", { name: item })).toBeVisible();
  }
  await page.keyboard.press("Escape");

  // The preview beside the settings follows what is typed, and so does the top bar.
  const preview = page.locator("#editor-preview");
  await expect(preview).toContainText("Booking page");
  await expect(preview.getByRole("heading", { name: "Onboarding" })).toBeVisible();
  await expect(save).toBeInViewport();
  await expect(footer).not.toContainText("Unsaved changes");
  await page.getByLabel("Title").fill("Onboarding call");
  await expect(preview.getByRole("heading", { name: "Onboarding call" })).toBeVisible();
  await expect(bar).toContainText("Onboarding call");
  await expect(footer).toContainText("Unsaved changes");

  // Each section is its own address; what was typed stays while moving between them.
  await nav.getByRole("link", { name: "Limits & buffers" }).click();
  await expect(page).toHaveURL(/\/limits$/);
  await expect(nav.getByRole("link", { name: "Limits & buffers" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("Buffer before (minutes)")).toBeVisible();
  await expect(page.getByLabel("Title")).toBeHidden();
  await expect(footer).toContainText("Unsaved changes");
  await nav.getByRole("link", { name: "Basics" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Onboarding call");

  // Hidden is saved with the rest, by the Save bar.
  await bar.getByRole("switch", { name: "Hidden" }).click();
  await save.click();
  await expect(page.getByText("Event type saved.")).toBeVisible();
  await expect(footer).not.toContainText("Unsaved changes");
  await page.reload();
  await expect(bar.getByRole("switch", { name: "Hidden" })).toBeChecked();

  // The preview shows the filled-in form for Booking form, the confirmation for Confirmation.
  await nav.getByRole("link", { name: "Booking form" }).click();
  await expect(preview.getByRole("button", { name: "Confirm booking" })).toBeVisible();
  await nav.getByRole("link", { name: "Confirmation" }).click();
  await expect(preview).toContainText("Confirmation page");
  await nav.getByRole("link", { name: "Reschedule & cancel" }).click();
  // The preview reads the same as Confirmation's, so wait for the address: a navigation that lands
  // after the search below resets it, and Enter then opens Basics.
  await expect(page).toHaveURL(/\/reschedule$/);
  await expect(preview).toContainText("Confirmation page");

  // The search narrows the sections; Enter opens the first.
  const search = page.getByLabel("Search settings");
  await search.fill("buffer");
  await expect(nav.getByRole("link")).toHaveText(["Limits & buffers"]);
  await search.press("Enter");
  await expect(page).toHaveURL(/\/limits$/);
  await search.fill("nothing like this");
  await expect(nav).toContainText("No setting matches.");
  await search.press("Escape");
  await expect(nav.getByRole("link", { name: "Webhooks" })).toBeVisible();

  // An error the server finds in another section takes the user there, and the sidebar marks it.
  await nav.getByRole("link", { name: "Basics" }).click();
  await pickOption(page, page.getByLabel("Add a location"), "Custom meeting link");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByLabel("Meeting link")).toBeVisible();
  await nav.getByRole("link", { name: "Limits & buffers" }).click();
  await save.click();
  await expect(page.getByText("Please fix the highlighted fields.")).toBeVisible();
  await expect(page).toHaveURL(/\/basics$/);
  await expect(nav.locator("[data-shell=nav-alert]")).toHaveCount(1);
  await expect(nav.getByRole("link", { name: "Basics has errors" })).toBeVisible();
  await page.getByLabel("Meeting link").fill("https://meet.example.com/onboarding");
  await save.click();
  await expect(page.getByText("Event type saved.")).toBeVisible();
  await expect(nav.locator("[data-shell=nav-alert]")).toHaveCount(0);

  // A workflow opens in a sheet whose footer saves it; its add button ends the section's heading line.
  await nav.getByRole("link", { name: "Workflows" }).click();
  await page.locator("[data-section-head]").getByRole("link", { name: "New workflow" }).click();
  const sheet = page.locator('[data-shell="sheet"]');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("[data-sheet-action]")).toContainText("Save workflow");
  await sheet.getByLabel("Name").fill("Thanks");
  await sheet.locator("[data-sheet-action]").click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("link", { name: "Thanks" })).toBeVisible();

  // Single-use links live under Privacy & security, the same way.
  await nav.getByRole("link", { name: "Privacy & security" }).click();
  await page.locator("[data-section-head]").getByRole("link", { name: "New link" }).click();
  await expect(sheet.locator("[data-sheet-action]")).toContainText("Create");
  await sheet.locator("[data-sheet-action]").click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("unused").first()).toBeVisible();

  // Embed from the ⋮ replaces an open sheet rather than stacking on it.
  await page.getByRole("link", { name: "New link" }).click();
  await expect(sheet).toBeVisible();
  await bar.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Embed" }).click();
  await expect(page).toHaveURL(/embed=/);
  await expect(page).not.toHaveURL(/[?&]link=/);
  await expect(sheet).toHaveCount(1);

  // The addresses before the sections had their own: the bare editor and its ?section= tabs.
  const base = new URL(page.url()).pathname.replace(/\/[^/]+$/, "");
  await page.goto(base);
  await expect(page).toHaveURL(new RegExp(`${base}/basics$`));
  await page.goto(`${base}?section=links`);
  await expect(page).toHaveURL(new RegExp(`${base}/privacy$`));
  await page.goto(`${base}?section=questions`);
  await expect(page).toHaveURL(new RegExp(`${base}/booking-form$`));
  // An unknown section is not found.
  expect((await page.goto(`${base}/nowhere`))?.status()).toBe(404);

  // Back to Event types leaves the editor, and the app's nav returns.
  await page.goto(`${base}/basics`);
  await page.locator("[data-shell=back-to-app]").click();
  await expect(page).toHaveURL(/\/event-types$/);
  await expect(page.locator("[data-shell=nav][data-nav=app]")).toBeVisible();
});

test("on a phone the preview is a tab, the sections are in the drawer and nothing scrolls sideways", async ({ page }) => {
  await signUpVerified(page, "Nia New", "editornew");
  await configureProfile(page, `nia${Date.now().toString(36)}`, "Europe/Berlin");
  await createEventType(page, "Phone check");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Phone check", exact: true }).click();
  await expect(page).toHaveURL(/\/basics$/);
  await waitForHydration(page);

  const views = page.getByRole("tablist", { name: "Settings or preview" });
  const save = page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" });
  await expect(views.getByRole("tab", { name: "Settings" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Title")).toBeVisible();
  await expect(page.locator("#editor-preview")).toBeHidden();
  await expect(save).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // The preview takes the whole width in its tab, never squeezed beside the settings.
  await page.getByLabel("Title").fill("Phone check call");
  await views.getByRole("tab", { name: "Preview" }).click();
  const preview = page.locator("#editor-preview");
  await expect(preview.getByRole("heading", { name: "Phone check call" })).toBeVisible();
  await expect(page.getByLabel("Title")).toBeHidden();
  const width = (await preview.boundingBox())!.width;
  expect(width).toBeGreaterThan(340);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await views.getByRole("tab", { name: "Settings" }).click();

  // The editor's sections are in the drawer, in place of the app's nav.
  await page.getByRole("button", { name: "Open menu" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("navigation", { name: "Event type settings" })).toBeVisible();
  await expect(drawer.locator("[data-shell=nav][data-nav=app]")).toHaveCount(0);
  await drawer.getByRole("link", { name: "Limits & buffers" }).click();
  await expect(page).toHaveURL(/\/limits$/);
  await expect(drawer).toBeHidden();
  await expect(page.getByLabel("Buffer before (minutes)")).toBeVisible();
});
