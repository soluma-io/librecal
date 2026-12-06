import { expect, test } from "@playwright/test";
import { configureProfile, createEventType, execSql, signUpVerified, waitForHydration } from "./helpers";
import { de, expectNoEnglish, makeGerman } from "./i18n";

test.describe.configure({ timeout: 120_000 });

test("a German host sees the schedule, the new schedule sheet and the troubleshooter in German", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Gerda Gastgeber", "i18nav");
  const username = `dav${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Berlin");
  // Created in English: the data (title, slug) stays as the host wrote it.
  await createEventType(page, "Erstgespräch", { minNotice: "0" });
  // The default schedule is created on first visit in the host's language; name it like a host would.
  await page.goto("/availability");
  await execSql("update schedule set name = $1 where user_id = (select id from \"user\" where email = $2)", ["Sprechzeiten", email]);
  await makeGerman(email);
  const fixtures = ["Sprechzeiten", "Erstgespräch", "erstgespraech", "Gerda Gastgeber", email, username, "localhost", "Europe/Berlin"];
  const namespaces = ["availability", "shell", "ui", "common"] as const;

  // The default schedule.
  await page.goto("/availability");
  await waitForHydration(page);
  await expect(page).toHaveTitle(new RegExp(de("availability", "page.title")));
  const bar = page.locator('[data-shell="top-bar"]');
  await expect(bar.getByRole("button", { name: de("availability", "editor.save"), exact: true })).toBeVisible();
  await expect(bar.getByText(de("availability", "editor.default"), { exact: true })).toBeVisible();
  await expect(bar.getByRole("link", { name: new RegExp(de("availability", "editor.newSchedule")) })).toBeVisible();
  const main = page.locator('[data-shell="main"]');
  await expect(main.getByText(de("availability", "editor.weeklyHours"), { exact: true })).toBeVisible();
  await expect(main.getByText(de("availability", "overrides.title"), { exact: true })).toBeVisible();
  await expect(main.getByRole("switch", { name: "Montag verfügbar" })).toBeVisible();
  await expect(main.getByRole("switch", { name: "Sonntag verfügbar" })).toBeVisible();
  await expect(main.getByRole("region", { name: de("availability", "glance.title") })).toBeVisible();
  await expect(main.getByRole("img", { name: "Montag, 09:00 bis 17:00" })).toBeVisible();
  await expect(page.locator('[data-shell="view-row"]')).toContainText("Verwendet von 1 Terminart");
  await expectNoEnglish(page, [...namespaces], fixtures);

  // The row menu, the copy dialog and an override.
  await main.getByRole("button", { name: "Weitere Aktionen für Montag" }).click();
  await expect(page.getByRole("menuitem", { name: de("availability", "weekly.copyToOther") })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: de("availability", "weekly.addRange") })).toBeVisible();
  await page.getByRole("menuitem", { name: de("availability", "weekly.copyToOther") }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Arbeitszeiten von Montag kopieren nach" })).toBeVisible();
  await expect(dialog.getByText("Dienstag")).toBeVisible();
  await dialog.getByRole("button", { name: de("availability", "weekly.apply") }).waitFor();
  await page.keyboard.press("Escape");
  await expect(main.getByLabel(de("availability", "overrides.addLabel"))).toBeVisible();

  // The new schedule sheet.
  await bar.getByRole("link", { name: new RegExp(de("availability", "editor.newSchedule")) }).click();
  const sheet = page.locator('[data-shell="sheet"]');
  await expect(sheet.getByRole("heading", { name: de("availability", "newSchedule.title") })).toBeVisible();
  await expect(sheet.getByLabel(de("availability", "newSchedule.name"))).toBeVisible();
  await expect(sheet.getByLabel(de("availability", "newSchedule.timeZone"))).toBeVisible();
  await expect(sheet.getByRole("button", { name: de("availability", "newSchedule.create") })).toBeVisible();
  await sheet.getByLabel(de("availability", "newSchedule.name")).fill("Sprechstunde");
  await sheet.getByRole("button", { name: de("availability", "newSchedule.create") }).click();
  await expect(bar.getByRole("heading", { name: "Sprechstunde", level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/availability\/[^/?]+$/);
  await expect(page).toHaveTitle(new RegExp(de("availability", "page.editTitle")));
  await bar.getByRole("button", { name: de("availability", "editor.save"), exact: true }).waitFor();
  await expectNoEnglish(page, [...namespaces], [...fixtures, "Sprechstunde"]);

  // The delete dialog.
  await bar.getByRole("button", { name: "Weitere Aktionen" }).click();
  await page.getByRole("menuitem", { name: de("availability", "editor.delete") }).click();
  const alert = page.getByRole("alertdialog");
  await expect(alert.getByRole("heading", { name: "„Sprechstunde“ löschen?" })).toBeVisible();
  await expect(alert.getByText(de("availability", "editor.deleteBody"))).toBeVisible();
  await alert.getByRole("button", { name: de("availability", "editor.cancel") }).click();

  // The troubleshooter.
  await page.goto("/availability/troubleshoot");
  await expect(bar.getByRole("heading", { name: de("availability", "troubleshoot.title"), level: 1 })).toBeVisible();
  const row = page.locator('[data-shell="view-row"]');
  await expect(row).toContainText(de("availability", "troubleshoot.eventType"));
  await expect(row).toContainText(de("availability", "troubleshoot.host"));
  await expect(row).toContainText(de("availability", "troubleshoot.date"));
  for (const key of ["colTime", "colStatus", "colReason"]) {
    await expect(page.getByRole("columnheader", { name: de("availability", `troubleshoot.${key}`) })).toBeVisible();
  }
  await expect(page.getByRole("cell", { name: de("availability", "troubleshoot.offered") }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: de("availability", "troubleshoot.reasons.outsideWorkingHours") }).first()).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);
});

test("?lang=en shows the availability page in English for a German account", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Greta Gast", "i18navlang");
  await makeGerman(email);
  await page.goto("/availability?lang=en");
  const bar = page.locator('[data-shell="top-bar"]');
  await expect(bar.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(page.getByText("Weekly hours", { exact: true })).toBeVisible();
});
