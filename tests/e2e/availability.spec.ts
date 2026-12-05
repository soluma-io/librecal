import { expect, test } from "@playwright/test";
import { configureProfile, createEventType, expectAccessible, guardBrowserErrors, signUpVerified } from "./helpers";

guardBrowserErrors();

test("the schedule view: top bar, quiet line, day rows, overrides, week at a glance", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Ava Availability", "avail");
  await page.goto("/availability");

  const bar = page.locator("[data-shell=top-bar]");
  await expect(bar.getByRole("heading", { name: "Working hours", level: 1 })).toBeVisible();
  await expect(bar.locator("[data-icon=availability]")).toBeVisible();
  await expect(bar.getByText("Default", { exact: true })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(bar.getByRole("link", { name: /New schedule/ })).toBeVisible();
  await bar.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Set as default" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Discard changes" })).toBeVisible();
  await page.keyboard.press("Escape");

  const line = page.locator("[data-shell=view-row]");
  await expect(line.getByLabel("Name")).toHaveValue("Working hours");
  await expect(line.getByLabel("Time zone")).toBeVisible();
  await expect(line).toContainText("Used by 0 event types");

  const main = page.locator("[data-shell=main]");
  await expect(main.getByText("Weekly hours", { exact: true })).toBeVisible();
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]) {
    await expect(main.getByRole("switch", { name: `${day} available` })).toBeVisible();
    await expect(main.getByRole("button", { name: `More actions for ${day}` })).toBeVisible();
  }
  await main.getByRole("button", { name: "More actions for Monday" }).click();
  await expect(page.getByRole("menuitem", { name: "Copy to other days" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(main.getByText("Date overrides", { exact: true })).toBeVisible();
  await expect(main.getByLabel("Add an override for")).toBeVisible();
  await expect(main.getByRole("region", { name: "Week at a glance" })).toBeVisible();
  await expectAccessible(page);
});

test("a new schedule is made in a sheet and appears in the panel; Set as default moves the chip", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Ned Newschedule", "avnew");
  await page.goto("/availability");
  await page.locator("[data-shell=top-bar]").getByRole("link", { name: /New schedule/ }).click();
  const sheet = page.locator("[data-shell=sheet]");
  await expect(sheet.getByLabel("Name")).toBeVisible();
  await expect(sheet.getByLabel("Time zone")).toBeVisible();
  await sheet.getByLabel("Name").fill("Support hours");
  await sheet.getByRole("button", { name: /Create/ }).click();
  await expect(page.locator("[data-shell=top-bar]").getByRole("heading", { name: "Support hours", level: 1 })).toBeVisible();
  await expect(page.locator("[data-shell=panel]").getByRole("link", { name: "Working hours" })).toBeVisible();

  const bar = page.locator("[data-shell=top-bar]");
  await bar.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Set as default" }).click();
  await expect(bar.getByText("Default", { exact: true })).toBeVisible();
});

test("the troubleshooter: inputs in the view row, a table of Time, Status and Because of", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Tess Trouble", "avtroub");
  await configureProfile(page, `tess${Date.now().toString(36)}`, "Europe/Istanbul");
  await createEventType(page, "Intro call", { minNotice: "0" });
  await page.goto("/availability/troubleshoot");
  const bar = page.locator("[data-shell=top-bar]");
  await expect(bar.getByRole("heading", { name: "Troubleshooter", level: 1 })).toBeVisible();
  const row = page.locator("[data-shell=view-row]");
  await expect(row).toContainText("Event type");
  await expect(row).toContainText("Host");
  await expect(row).toContainText("Date");
  await expect(page.getByRole("columnheader", { name: "Time" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Status" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Because of" })).toBeVisible();
  await expectAccessible(page);
});
