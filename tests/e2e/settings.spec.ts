import { expect, test } from "@playwright/test";
import { expectAccessible, guardBrowserErrors, pickOption, signUpVerified, waitForHydration } from "./helpers";

/** The settings page: a section list, Save in the top bar, the account's deletion last. */
guardBrowserErrors();

test("settings list their sections, save a time zone and end with Delete account", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Sam Settings", "settings");
  await page.goto("/settings/profile");
  await waitForHydration(page);

  // The top bar names the place; Save sits in it.
  const bar = page.locator("[data-shell=top-bar]");
  await expect(bar.locator("h1")).toHaveText("Settings");
  await expect(bar.getByRole("button", { name: "Save settings" })).toBeVisible();

  const sections = page.getByRole("navigation", { name: "Settings sections" });
  const names = await sections.getByRole("link").allInnerTexts();
  expect(names).toEqual(["Profile", "Region and time", "Appearance", "Booking", "Delete account"]);

  // Every section is on the page; the list marks the one it jumped to.
  await expect(page.getByLabel("Username")).toBeVisible();
  await expect(page.getByLabel("Time zone")).toBeVisible();
  await sections.getByRole("link", { name: "Appearance" }).click();
  await expect(sections.getByRole("link", { name: "Appearance" })).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeInViewport();
  await expectAccessible(page);

  await page.getByLabel("Username").fill(`sam${Date.now().toString(36)}`);
  // A change in one section saves with the others, and says it is unsaved until then.
  await pickOption(page, page.getByLabel("Time zone"), "Europe/Berlin");
  await expect(bar.getByText("Unsaved changes")).toBeVisible();
  await bar.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByLabel("Time zone")).toContainText("Europe/Berlin");

  // Delete account is the last section and only asks; it does not delete.
  await sections.getByRole("link", { name: "Delete account" }).click();
  await expect(page.getByRole("heading", { name: "Delete account" })).toBeInViewport();
  await page.getByRole("button", { name: "Delete account…" }).click();
  await expect(page.getByRole("alertdialog").getByRole("heading", { name: "Delete your account?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("settings are one bar and sections on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUpVerified(page, "Pia Settings", "settingsp");
  await page.goto("/settings/profile");
  await waitForHydration(page);
  await expect(page.locator("header:visible")).toHaveCount(1);
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await expect(sections).toBeVisible();
  await sections.getByRole("link", { name: "Booking" }).click();
  await expect(page.getByLabel("Allow group bookings with you")).toBeInViewport();
});
