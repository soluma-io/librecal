import { expect, test } from "@playwright/test";
import { configureProfile, createEventType, pickOption, signUpVerified, waitForHydration } from "./helpers";

/** The event type editor: top bar, section list, workflow and single-use link sheets. */

test("the editor's top bar, section list and sheets", async ({ page }) => {
  test.setTimeout(60_000); // one long walk through every section and both sheets
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Edda Editor", "editor");
  await configureProfile(page, `edda${Date.now().toString(36)}`, "Europe/Istanbul");

  // A new event type: the top bar's button creates it, and every section is in one scroll.
  await page.goto("/event-types/new");
  await waitForHydration(page);
  const bar = page.locator('[data-shell="top-bar"]');
  await expect(bar.getByRole("button", { name: "Create event type" })).toBeVisible();
  // The only such button is the bar's: the form has none of its own.
  await expect(page.getByRole("button", { name: "Create event type" })).toHaveCount(1);
  await page.goto("/event-types");
  await createEventType(page, "Onboarding", { minNotice: "0" });
  await page.getByRole("link", { name: "Onboarding", exact: true }).click();
  await waitForHydration(page);

  // Top bar: the place, the event type as the crumb, Save and a ⋮; no link out.
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText("Event types");
  await expect(bar.locator('[data-icon="event-types"]')).toBeVisible();
  await expect(bar).toContainText("Onboarding");
  await expect(bar.getByRole("button", { name: "Save changes" })).toHaveText("Save");
  await expect(bar.locator("a[target=_blank]")).toHaveCount(0);
  await expect(bar).not.toContainText("Unsaved changes");
  await page.getByLabel("Title").fill("Onboarding call");
  await expect(bar).toContainText("Unsaved changes");

  // The ⋮ holds Preview, Embed, Copy link, Duplicate and Delete.
  await bar.getByRole("button", { name: "More actions" }).click();
  for (const item of ["Preview page", "Embed", "Copy link", "Duplicate", "Delete"]) {
    await expect(page.getByRole("menuitem", { name: item })).toBeVisible();
  }
  await page.keyboard.press("Escape");

  // Saving clears the status.
  await bar.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Event type saved.")).toBeVisible();
  await expect(bar).not.toContainText("Unsaved changes");

  // The section list: ten sections, one shown at a time, in the URL.
  const sections = page.getByRole("navigation", { name: "Sections" });
  for (const name of ["Basics", "Duration", "Limits", "Locations", "questions", "Advanced", "Policies", "Calendars", "Workflows", "Single-use links"]) {
    await expect(sections.getByRole("link", { name })).toBeVisible();
  }
  await expect(page.getByLabel("Buffer before (minutes)")).toBeHidden();
  await sections.getByRole("link", { name: "Limits" }).click();
  await expect(page).toHaveURL(/section=limits/);
  await expect(page.getByLabel("Buffer before (minutes)")).toBeVisible();
  await expect(page.getByLabel("Title")).toBeHidden();

  // An error the server finds in a hidden section takes the user there, and the list marks that section.
  await sections.getByRole("link", { name: "Locations" }).click();
  await pickOption(page, page.getByLabel("Add a location"), "Custom meeting link");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByLabel("Meeting link")).toBeVisible();
  await sections.getByRole("link", { name: "Basics" }).click();
  await expect(page).toHaveURL(/section=basics/);
  await page.getByLabel("Title").fill("Onboarding chat");
  await bar.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Please fix the highlighted fields.")).toBeVisible();
  await expect(page).toHaveURL(/section=locations/);
  await expect(page.getByText("Enter the location details")).toBeVisible();
  await expect(sections.locator('[data-invalid="true"]')).toHaveCount(1);
  await expect(sections.getByRole("link", { name: "Locations" })).toHaveAttribute("data-invalid", "true");
  // Fixing it and saving clears the mark.
  await page.getByLabel("Meeting link").fill("https://meet.example.com/onboarding");
  await bar.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Event type saved.")).toBeVisible();
  await expect(sections.locator("[data-invalid]")).toHaveCount(0);

  // A workflow opens in a sheet whose footer saves it.
  await sections.getByRole("link", { name: "Workflows" }).click();
  await page.getByRole("link", { name: "New workflow" }).click();
  const sheet = page.locator('[data-shell="sheet"]');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("[data-sheet-action]")).toContainText("Save workflow");
  await sheet.getByLabel("Name").fill("Thanks");
  await sheet.locator("[data-sheet-action]").click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("link", { name: "Thanks" })).toBeVisible();

  // A single-use link, the same way.
  await sections.getByRole("link", { name: "Single-use links" }).click();
  await page.getByRole("link", { name: "New link" }).click();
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
});

test("a new event type's top bar says Create event type; below 1100 px the sections are a row of tabs", async ({ page }) => {
  await signUpVerified(page, "Nia New", "editornew");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/event-types/new");
  await waitForHydration(page);
  await expect(page.locator("header")).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create event type" })).toBeVisible();
});
