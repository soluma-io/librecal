import { expect, type Page, test } from "@playwright/test";
import { expectAccessible, signUpVerified } from "./helpers";

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

test("wide: panel 256 with a 48 px head, 28 px items, no foot, the right children open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Sasha Shell", "shellw");
  await page.goto("/event-types");
  const panel = page.locator("[data-shell=panel]").first();
  expect((await box(page, "[data-shell=panel]")).width).toBe(256);
  expect((await box(page, "[data-shell=panel-head]")).height).toBe(48);
  expect((await box(page, "[data-shell=nav-item]")).height).toBe(28);
  expect(await panel.evaluate((el) => el.lastElementChild?.getAttribute("data-shell"))).toBe("nav"); // no foot
  await expect(panel.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await expect(panel.getByRole("link", { name: "Event types" })).toHaveAttribute("aria-current", "page");
  await expect(panel.getByRole("link", { name: /^Upcoming/ })).toHaveCount(0);
  await page.goto("/bookings");
  await expect(panel.getByRole("link", { name: /^Upcoming/ })).toHaveAttribute("aria-current", "page");
  await page.goto("/availability");
  await expect(panel.getByRole("link", { name: "Troubleshooter" })).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe("13px");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
  await expectAccessible(page);
});

test("medium: the panel is a 280 px drawer from the hamburger and closes on a tap", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await signUpVerified(page, "Mia Medium", "shellm");
  await expect(page.locator("[data-shell=panel]").first()).toBeHidden();
  await page.getByRole("button", { name: "Open menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  expect((await drawer.boundingBox())!.width).toBeCloseTo(280, 0);
  await drawer.getByRole("link", { name: "Availability" }).click();
  await expect(page).toHaveURL(/\/availability/);
  await expect(drawer).toBeHidden();
});

test("phone: drawer 300", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUpVerified(page, "Pat Phone", "shellp");
  await page.getByRole("button", { name: "Open menu" }).click();
  expect((await page.getByRole("dialog", { name: "Menu" }).boundingBox())!.width).toBeCloseTo(300, 0);
});

test("account menu: settings, theme, sign out", async ({ page }) => {
  await signUpVerified(page, "Hana Head", "shellh");
  const open = () => page.getByRole("button", { name: "Account menu" }).click();
  await open();
  await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await open();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings\/profile/);
  await open();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
});
