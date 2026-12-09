import { expect, test } from "@playwright/test";
import { configureProfile, createEventType, signUpVerified, waitForHydration } from "./helpers";
import { de, expectNoEnglish, makeGerman } from "./i18n";

test.describe.configure({ timeout: 120_000 });

test("a German host sees the event type list, the new page and every editor section in German", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Gerda Gastgeber", "i18net");
  const username = `det${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Berlin");
  // Created in English: the data (title, slug) stays as the host wrote it.
  await createEventType(page, "Alpha chat");
  await makeGerman(email);
  // The default calendar event name is data (a title stays as the template writes it).
  // The stored booking title's default ("<event> between <host> and <attendee>") is data, the same
  // in every language; the Confirmation preview shows it as calendars will.
  const sampleTitle = `Alpha chat between Gerda Gastgeber and ${de("eventTypes", "preview.sampleName")}`;
  const fixtures = [sampleTitle, "Alpha chat", "alpha-chat", "Gerda Gastgeber", email, username, "localhost", "{event} between {host} and {attendee}"];

  // The list.
  await page.goto("/event-types");
  const bar = page.locator('[data-shell="top-bar"]');
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(de("eventTypes", "list.title"));
  await expect(bar.getByRole("link", { name: de("eventTypes", "list.add") })).toBeVisible();
  const tabs = page.locator('[data-shell="view-row"]').getByRole("navigation", { name: de("eventTypes", "list.statusLabel") });
  await expect(tabs.getByRole("link", { name: new RegExp(`^${de("eventTypes", "list.filterAll")}`) })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: de("eventTypes", "list.search") })).toBeVisible();
  await expect(page.locator("[data-list-head]").getByText(de("eventTypes", "list.colWeek"), { exact: true })).toBeVisible();
  await expectNoEnglish(page, ["eventTypes", "shell", "ui", "common"], fixtures);

  // The row menu and the delete dialog.
  await page.getByRole("button", { name: "Weitere Aktionen für Alpha chat" }).click();
  for (const key of ["edit", "duplicate", "moveUp", "moveDown", "delete"]) {
    await expect(page.getByRole("menuitem", { name: de("eventTypes", `rowActions.${key}`) })).toBeVisible();
  }
  await page.getByRole("menuitem", { name: de("eventTypes", "rowActions.delete") }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("heading", { name: "„Alpha chat“ löschen?" })).toBeVisible();
  await expect(dialog.getByText(de("eventTypes", "rowActions.deleteBody"))).toBeVisible();
  await dialog.getByRole("button", { name: de("eventTypes", "rowActions.cancel") }).click();

  // The new page: a title and a length, then the editor opens.
  await page.goto("/event-types/new");
  await waitForHydration(page);
  const footer = page.locator("[data-shell=save-footer]");
  await expect(footer.getByRole("button", { name: de("eventTypes", "editor.save") })).toBeVisible();
  await expect(footer.getByRole("link", { name: de("eventTypes", "editor.cancel") })).toBeVisible();
  await expect(page.getByText(de("eventTypes", "editor.newIntro"))).toBeVisible();
  await expect(page.getByLabel(de("eventTypes", "basics.title"))).toBeVisible();
  await expectNoEnglish(page, ["eventTypes", "shell", "ui", "common"], [...fixtures, "Jitsi Meet"]);

  // The editor, section by section: its sidebar, each section and the preview beside it.
  await page.goto("/event-types");
  await page.getByRole("link", { name: "Alpha chat", exact: true }).click();
  await expect(page).toHaveURL(/\/event-types\/[^/?]+\/basics$/, { timeout: 30_000 });
  await waitForHydration(page);
  await expect(footer.getByRole("button", { name: de("eventTypes", "editor.save") })).toBeVisible();
  const editorSections = page.getByRole("navigation", { name: de("eventTypes", "editorNav.label") });
  for (const group of ["setup", "booking", "policies", "automation"] as const) {
    await expect(editorSections.getByRole("group", { name: de("eventTypes", `editorNav.groups.${group}`) })).toBeVisible();
  }
  await expect(page.getByLabel(de("eventTypes", "editorNav.search"))).toBeVisible();
  const keys = ["basics", "availability", "booking-form", "confirmation", "appearance", "payments", "recurring", "limits", "reschedule", "privacy", "apps", "workflows", "webhooks"] as const;
  for (const key of keys) {
    await editorSections.getByRole("link", { name: de("eventTypes", `sections.${key}`), exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${key}$`));
    await expect(page.locator("#editor-settings h2").locator("visible=true").first()).toHaveText(de("eventTypes", `sections.${key}`));
    // The workflows panel belongs to the automation area (its own task).
    if (key === "workflows") continue;
    await expectNoEnglish(page, ["eventTypes", "shell", "ui", "common"], [...fixtures, "Jitsi Meet", "Google Meet", "Microsoft Teams", "Zoom"]);
  }

  // The single-use link sheet, under Privacy & security.
  await editorSections.getByRole("link", { name: de("eventTypes", "sections.privacy"), exact: true }).click();
  await page.getByRole("link", { name: de("eventTypes", "privateLinks.newLink") }).click();
  const sheet = page.locator('[data-shell="sheet"]');
  await expect(sheet.getByRole("heading", { name: de("eventTypes", "privateLinks.sheetTitle") })).toBeVisible();
  await expect(sheet.getByText(de("eventTypes", "privateLinks.expiresLabel"))).toBeVisible();
  await sheet.getByRole("button", { name: de("eventTypes", "privateLinks.create") }).click();
  await expect(page.getByText(de("eventTypes", "privateLinks.statusActive")).first()).toBeVisible();

  // Unsaved changes and the delete dialog speak German too.
  await editorSections.getByRole("link", { name: de("eventTypes", "sections.basics"), exact: true }).click();
  await page.getByLabel(de("eventTypes", "basics.title")).fill("Alpha chat 2");
  await expect(footer.getByText(de("eventTypes", "editor.unsaved"))).toBeVisible();
  await bar.getByRole("button", { name: "Weitere Aktionen" }).click();
  for (const key of ["previewPage", "embed", "copyLink", "duplicate", "delete"]) {
    await expect(page.getByRole("menuitem", { name: de("eventTypes", `editor.${key}`) })).toBeVisible();
  }
});

test("?lang=en shows the editor in English for a German account", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Greta Gast", "i18netlang");
  await makeGerman(email);
  await page.goto("/event-types/new?lang=en");
  await expect(page.getByLabel("Title")).toBeVisible();
  await expect(page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" })).toBeVisible();
});
