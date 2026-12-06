import { expect, test } from "@playwright/test";
import { guardBrowserErrors, signUpVerified } from "./helpers";
import { de, expectNoEnglish, makeGerman } from "./i18n";

guardBrowserErrors();

test("a German host sees the panel, the home page and the account menu in German", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Gerda Gastgeber", "i18nshell");
  await makeGerman(email);
  await page.goto("/dashboard");

  const panel = page.locator("[data-shell=panel]").first();
  await expect(panel.getByRole("navigation", { name: de("shell", "chrome.main") })).toBeVisible();
  await expect(panel.getByRole("link", { name: de("shell", "nav.eventTypes") })).toBeVisible();
  await expect(panel.getByRole("link", { name: de("shell", "nav.availability") })).toBeVisible();
  await expect(page.locator("[data-shell=top-bar] h1")).toHaveText(de("shell", "home.title"));

  const main = page.locator("[data-shell=main]");
  await expect(main.getByRole("heading", { name: de("shell", "home.setup.title") })).toBeVisible();
  await expect(main.getByRole("region", { name: de("shell", "home.stats.label") })).toBeVisible();

  await page.getByRole("button", { name: de("shell", "account.menu") }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: de("shell", "account.settings") })).toBeVisible();
  await expect(menu.getByRole("menuitemradio", { name: de("shell", "account.themeDark") })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: de("shell", "account.signOut") })).toBeVisible();
  await expect(menu).toContainText(de("shell", "account.theme"));
  await page.keyboard.press("Escape");

  await expectNoEnglish(page, ["shell", "ui", "common"], ["Gerda Gastgeber", email, "localhost"]);
});

test("?lang=en overrides a German account and the menu returns to English", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Greta Gast", "i18nlang");
  await makeGerman(email);
  await page.goto("/dashboard?lang=en");
  await expect(page.locator("[data-shell=panel]").first().getByRole("link", { name: "Event types" })).toBeVisible();
  await expect(page.locator("[data-shell=top-bar] h1")).toHaveText("Home");
});

test("the phone drawer speaks German", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const email = await signUpVerified(page, "Pia Phone", "i18nphone");
  await makeGerman(email);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: de("shell", "chrome.openMenu") }).click();
  const drawer = page.getByRole("dialog", { name: de("shell", "chrome.menuTitle") });
  await expect(drawer.getByRole("link", { name: de("shell", "nav.eventTypes") })).toBeVisible();
});
