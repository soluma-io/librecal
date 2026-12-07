import { expect, test } from "@playwright/test";
import { configureProfile, expectAccessible, expectSaved, guardBrowserErrors, pickOption, signUpVerified, waitForHydration } from "./helpers";

/**
 * The Settings page is a configuration page (design-kit rule 13): the path on the left of the top
 * bar, the title centred, centred icon tabs that are addresses, one centred column, and every
 * setting saved as it changes (no Save button). A refused save shows at its field and loses nothing.
 */
guardBrowserErrors();

const TABS = ["Profile", "Region & time", "Appearance", "Booking", "Security", "Apps", "Danger zone"];

test("settings take the configuration layout, and each tab is its own address", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Sam Settings", "settings");
  await page.goto("/settings/profile");
  await waitForHydration(page);

  const bar = page.locator("[data-shell=top-bar]");
  await expect(bar.getByRole("navigation", { name: "Path" })).toHaveText("Account/Settings");
  const title = bar.locator("h1");
  await expect(title).toHaveText("Settings");
  const [barBox, titleBox] = [await bar.boundingBox(), await title.boundingBox()];
  expect(Math.abs(titleBox!.x + titleBox!.width / 2 - (barBox!.x + barBox!.width / 2))).toBeLessThan(2);
  await expect(page.getByRole("button", { name: /save/i })).toHaveCount(0);

  const tabs = page.getByRole("navigation", { name: "Settings" });
  expect(await tabs.getByRole("link").allInnerTexts()).toEqual(TABS);
  await expect(tabs.getByRole("link", { name: "Profile" })).toHaveAttribute("aria-current", "page");
  // One centred column, at most 760 wide.
  const column = page.locator("main form").first();
  const box = (await column.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(696);
  expect(Math.abs(box.x + box.width / 2 - (barBox!.x + barBox!.width / 2))).toBeLessThan(2);
  await expectAccessible(page);

  await tabs.getByRole("link", { name: "Region & time" }).click();
  await expect(page).toHaveURL(/\/settings\/profile\?tab=region$/);
  await expect(page.getByLabel("Time zone")).toBeVisible();
  await expect(page.getByLabel("Username")).toHaveCount(0);
  await page.reload();
  await expect(tabs.getByRole("link", { name: "Region & time" })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page.getByLabel("Username")).toBeVisible();

  // The Danger zone is its own tab and only asks; it does not delete.
  await tabs.getByRole("link", { name: "Danger zone" }).click();
  await expect(page.getByRole("heading", { name: "Danger zone" })).toBeVisible();
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("alertdialog").getByRole("heading", { name: "Delete your account?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("settings save as they change: text after a pause, switches and selects at once", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Sol Saves", "settingss");
  await page.goto("/settings/profile");
  await waitForHydration(page);
  const tabs = page.getByRole("navigation", { name: "Settings" });

  await page.getByLabel("Name", { exact: true }).fill("Sol Saved");
  await expectSaved(page);
  await tabs.getByRole("link", { name: "Region & time" }).click();
  await pickOption(page, page.getByLabel("First day"), "Sunday");
  await expectSaved(page);
  await pickOption(page, page.getByLabel("Clock"), "12-hour (2:30 PM)");
  await expectSaved(page);
  await tabs.getByRole("link", { name: "Booking" }).click();
  await page.getByRole("switch", { name: "Allow group bookings with you" }).click();
  await expectSaved(page);
  await tabs.getByRole("link", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Dark", exact: true }).check();
  await expectSaved(page);
  await expect(page.locator("html")).toHaveClass(/dark/);

  await page.goto("/settings/profile");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Sol Saved");
  await page.goto("/settings/profile?tab=region");
  await expect(page.getByLabel("First day")).toContainText("Sunday");
  await expect(page.getByLabel("Clock")).toContainText("12-hour");
  await page.goto("/settings/profile?tab=booking");
  await expect(page.getByRole("switch", { name: "Allow group bookings with you" })).toBeChecked();
});

test("a refused save shows its error at the field, keeps the value and holds back nothing else", async ({ browser }) => {
  const stamp = Date.now().toString(36);
  const other = await (await browser.newContext()).newPage();
  await signUpVerified(other, "Ona Other", "settingso");
  await configureProfile(other, `ona${stamp}`, "UTC");
  await other.context().close();

  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await signUpVerified(page, "Rae Refused", "settingsr");
  await configureProfile(page, `rae${stamp}`, "UTC");
  await page.goto("/settings/profile");
  await waitForHydration(page);

  const username = page.getByLabel("Username");
  await username.fill(`ona${stamp}`);
  await expect(page.getByText("This username is already taken")).toBeVisible();
  await expect(username).toHaveAttribute("aria-invalid", "true");
  await expect(username).toHaveValue(`ona${stamp}`);
  await expect(page.locator("main form > [role=status]")).toHaveText("Not saved.");
  await username.fill("dashboard");
  await expect(page.getByText("This username is reserved")).toBeVisible();

  // Another setting still saves; the refused one waits in its field, and its tab says so.
  const tabs = page.getByRole("navigation", { name: "Settings" });
  await tabs.getByRole("link", { name: "Region & time" }).click();
  await pickOption(page, page.getByLabel("First day"), "Saturday");
  await expect(tabs.getByRole("link", { name: /Profile/ })).toContainText("(has errors)");
  await tabs.getByRole("link", { name: /Profile/ }).click();
  await expect(username).toHaveValue("dashboard");
  await expect(page.getByText("This username is reserved")).toBeVisible();

  // Leaving with a refused value asks first.
  const asked = page.waitForEvent("dialog").then(async (dialog) => {
    expect(dialog.type()).toBe("beforeunload");
    await dialog.accept();
  });
  await page.goto("/settings/profile?tab=region");
  await asked;
  await expect(page.getByLabel("First day")).toContainText("Saturday");
  await page.goto("/settings/profile");
  await expect(page.getByLabel("Username")).toHaveValue(`rae${stamp}`);

  // Fixing it saves it.
  await page.getByLabel("Username").fill(`rae${stamp}x`);
  await expectSaved(page);
  await page.reload();
  await expect(page.getByLabel("Username")).toHaveValue(`rae${stamp}x`);
  await page.context().close();
});

test("settings on a phone: one bar, a centred title and tabs that scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUpVerified(page, "Pia Settings", "settingsp");
  await page.goto("/settings/profile");
  await waitForHydration(page);
  await expect(page.locator("header:visible")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
  await expect(page.locator("[data-shell=top-bar] h1")).toHaveText("Settings");
  await expect(page.getByRole("navigation", { name: "Path" })).toBeHidden();
  const row = page.locator("[data-shell=view-row]");
  expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Booking" }).click();
  await expect(page.getByLabel("Allow group bookings with you")).toBeInViewport();
  // The column takes the width, 16 px at the sides.
  const field = (await page.getByRole("switch", { name: "Allow group bookings with you" }).locator("xpath=ancestor::section[1]").boundingBox())!;
  expect(field.x).toBe(16);
  expect(field.width).toBe(390 - 32);
});
