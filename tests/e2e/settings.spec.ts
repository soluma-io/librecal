import { expect, test } from "@playwright/test";
import { expectAccessible, guardBrowserErrors, pickOption, signUpVerified, waitForHydration } from "./helpers";

/** The settings page: a section list, Save in the top bar, the account's deletion last. */
guardBrowserErrors();

test("settings show one section at a time, save across them and end with Delete account", async ({ page }) => {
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

  // One section shows at a time, beside the list, its fields as label and control rows.
  await expect(sections.getByRole("link", { name: "Profile" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("Username")).toBeVisible();
  await expect(page.getByLabel("Time zone")).toBeHidden();
  await sections.getByRole("link", { name: "Region and time" }).click();
  await expect(page).toHaveURL(/\?section=region$/);
  await expect(sections.getByRole("link", { name: "Region and time" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Region and time" })).toBeVisible();
  await expect(page.getByLabel("Time zone")).toBeVisible();
  await expect(page.getByLabel("Username")).toBeHidden();
  const listBox = (await sections.boundingBox())!;
  const fieldBox = (await page.getByLabel("Time zone").boundingBox())!;
  expect(fieldBox.x).toBeGreaterThan(listBox.x + listBox.width);
  const labelBox = (await page.locator("label[for=timeZone]").boundingBox())!;
  expect(fieldBox.x).toBeGreaterThan(labelBox.x + labelBox.width);
  await expectAccessible(page);

  // A change in one section saves with one in another, and says it is unsaved until then.
  await sections.getByRole("link", { name: "Profile" }).click();
  await page.getByLabel("Username").fill(`sam${Date.now().toString(36)}`);
  await sections.getByRole("link", { name: "Region and time" }).click();
  await pickOption(page, page.getByLabel("Time zone"), "Europe/Berlin");
  await expect(bar.getByText("Unsaved changes")).toBeVisible();
  await bar.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByLabel("Time zone")).toContainText("Europe/Berlin");

  // A server error in a hidden section brings that section up and marks it in the list.
  await sections.getByRole("link", { name: "Profile" }).click();
  await page.getByLabel("Username").fill("dashboard");
  await sections.getByRole("link", { name: "Appearance" }).click();
  await expect(page.getByLabel("Username")).toBeHidden();
  await bar.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("This username is reserved")).toBeVisible();
  await expect(page).toHaveURL(/\?section=profile$/);
  await expect(sections.getByRole("link", { name: /^Profile\s*\(has errors\)$/ })).toBeVisible();

  // Delete account is the last section and only asks; it does not delete.
  await sections.getByRole("link", { name: "Delete account" }).click();
  await expect(page.getByRole("heading", { name: "Delete account" })).toBeVisible();
  await page.getByRole("button", { name: "Delete account…" }).click();
  await expect(page.getByRole("alertdialog").getByRole("heading", { name: "Delete your account?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("settings are one bar and a row of sections on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUpVerified(page, "Pia Settings", "settingsp");
  await page.goto("/settings/profile");
  await waitForHydration(page);
  await expect(page.locator("header:visible")).toHaveCount(1);
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await expect(sections).toBeVisible();
  await sections.getByRole("link", { name: "Booking" }).click();
  await expect(page.getByLabel("Allow group bookings with you")).toBeInViewport();
  await expect(page.getByLabel("Username")).toBeHidden();
});
