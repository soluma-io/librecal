import { expect, test } from "@playwright/test";
import { configureProfile, createEventType, execSql, expectTopBar, signUpVerified, waitForHydration } from "./helpers";
import { de, expectNoEnglish, makeGerman } from "./i18n";

test.describe.configure({ timeout: 120_000 });

test("a German host sees the list, a schedule, the new schedule sheet and the troubleshooter in German", async ({ page }) => {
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

  // The list.
  await page.goto("/availability");
  await expect(page).toHaveTitle(new RegExp(de("availability", "page.title")));
  const bar = page.locator('[data-shell="top-bar"]');
  await expect(bar.getByRole("heading", { name: de("availability", "page.title"), level: 1 })).toBeVisible();
  await expect(bar.getByRole("link", { name: de("availability", "list.newShort"), exact: true })).toBeVisible();
  const main = page.locator('[data-shell="main"]');
  const row = main
    .getByRole("list", { name: de("availability", "list.label") })
    .getByRole("link", { name: /^Sprechzeiten/ });
  await expect(row).toContainText(de("availability", "list.default"));
  await expect(row).toContainText("Mo – Fr · 09:00 – 17:00");
  await bar.getByRole("button", { name: "Weitere Aktionen" }).click();
  await expect(page.getByRole("menuitem", { name: de("availability", "list.troubleshooter") })).toBeVisible();
  await page.keyboard.press("Escape");
  await expectNoEnglish(page, [...namespaces], fixtures);

  // The default schedule.
  await row.click();
  await expect(page).toHaveURL(/\/availability\/[^/?]+$/);
  await waitForHydration(page);
  await expect(page).toHaveTitle(new RegExp(de("availability", "page.editTitle")));
  await expectTopBar(page, de("availability", "page.title"), ["Sprechzeiten"]);
  const footer = page.locator('[data-shell="save-footer"]');
  await expect(footer.getByRole("button", { name: de("availability", "editor.save") })).toBeVisible();
  await expect(main.getByLabel(de("availability", "editor.name"), { exact: true })).toHaveValue("Sprechzeiten");
  await expect(main.getByLabel(de("availability", "editor.timeZone"), { exact: true })).toBeVisible();
  await expect(main.getByText(de("availability", "editor.weeklyHours"), { exact: true })).toBeVisible();
  await expect(main.getByText(de("availability", "overrides.title"), { exact: true })).toBeVisible();
  await expect(main.getByText("40 Stunden pro Woche")).toBeVisible();
  await expect(
    main.getByText(`${de("availability", "editor.defaultSchedule")} · Verwendet von 1 Terminart`),
  ).toBeVisible();
  await expect(main.getByRole("switch", { name: "Montag verfügbar" })).toBeVisible();
  await expect(main.getByRole("switch", { name: "Sonntag verfügbar" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Montag, Zeitraum 1, Beginn" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Montag, Zeitraum 1 entfernen" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Zeitraum für Montag hinzufügen" })).toBeVisible();
  await expect(main.getByTestId("day-row").filter({ hasText: "Sonntag" })).toContainText(
    de("availability", "weekly.unavailable"),
  );
  await expectNoEnglish(page, [...namespaces], fixtures);

  // The copy dialog, the unsaved note and an override.
  await main.getByRole("button", { name: "Arbeitszeiten von Montag auf andere Tage kopieren" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Arbeitszeiten von Montag kopieren nach" })).toBeVisible();
  await expect(dialog.getByText("Dienstag")).toBeVisible();
  await dialog.getByRole("button", { name: de("availability", "weekly.apply") }).waitFor();
  await page.keyboard.press("Escape");
  await main.getByRole("button", { name: "Zeitraum für Montag hinzufügen" }).click();
  await expect(footer).toContainText(de("availability", "editor.unsaved"));
  await footer.getByRole("button", { name: de("availability", "editor.discard") }).click();
  await expect(main.locator("[data-section-head]").getByRole("button", { name: de("availability", "overrides.add") })).toBeVisible();

  // The ⋮ and the delete dialog: the default schedule can't be deleted, so on a new one below.
  await bar.getByRole("button", { name: "Weitere Aktionen" }).click();
  await expect(page.getByRole("menuitem", { name: de("availability", "editor.setDefault") })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: de("availability", "editor.troubleshooter") })).toBeVisible();
  await page.keyboard.press("Escape");

  // The new schedule sheet.
  await page.goto("/availability");
  await bar.getByRole("link", { name: de("availability", "list.newShort"), exact: true }).click();
  const sheet = page.locator('[data-shell="sheet"]');
  await expect(sheet.getByRole("heading", { name: de("availability", "newSchedule.title") })).toBeVisible();
  await expect(sheet.getByLabel(de("availability", "newSchedule.name"))).toBeVisible();
  await expect(sheet.getByLabel(de("availability", "newSchedule.timeZone"))).toBeVisible();
  await expect(sheet.getByRole("button", { name: de("availability", "newSchedule.save") })).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);
  await sheet.getByLabel(de("availability", "newSchedule.name")).fill("Sprechstunde");
  await sheet.getByRole("button", { name: de("availability", "newSchedule.save") }).click();
  await expect(bar.locator("[data-shell=crumb]")).toHaveText("/ Sprechstunde", { timeout: 30_000 });
  await expect(page).toHaveURL(/\/availability\/[^/?]+$/);
  await expect(page).toHaveTitle(new RegExp(de("availability", "page.editTitle")));
  await footer.getByRole("button", { name: de("availability", "editor.save") }).waitFor();
  await expectNoEnglish(page, [...namespaces], [...fixtures, "Sprechstunde"]);

  // The delete dialog.
  await bar.getByRole("button", { name: "Weitere Aktionen" }).click();
  await page.getByRole("menuitem", { name: de("availability", "editor.delete") }).click();
  const alert = page.getByRole("alertdialog");
  await expect(alert.getByRole("heading", { name: "„Sprechstunde“ löschen?" })).toBeVisible();
  await expect(alert.getByText(de("availability", "editor.deleteBody"))).toBeVisible();
  await alert.getByRole("button", { name: de("availability", "editor.cancel") }).click();

  // The troubleshooter.
  // Next Wednesday: today late in the evening has only past times, which hide the working-hours reason.
  const wednesday = new Date();
  wednesday.setUTCDate(wednesday.getUTCDate() + ((3 - wednesday.getUTCDay() + 7) % 7 || 7));
  await page.goto(`/availability/troubleshoot?date=${wednesday.toISOString().slice(0, 10)}`);
  await expectTopBar(page, de("availability", "page.title"), [de("availability", "troubleshoot.title")]);
  await expect(bar.locator("h1").getByRole("link", { name: de("availability", "page.title") })).toBeVisible();
  const controls = page.getByRole("group", { name: de("availability", "troubleshoot.filtersLabel") });
  await expect(controls).toContainText(de("availability", "troubleshoot.eventType"));
  await expect(controls).toContainText(de("availability", "troubleshoot.host"));
  await expect(controls).toContainText(de("availability", "troubleshoot.date"));
  for (const key of ["colTime", "colStatus", "colReason"]) {
    await expect(page.getByRole("columnheader", { name: de("availability", `troubleshoot.${key}`) })).toBeVisible();
  }
  await expect(page.getByRole("cell", { name: de("availability", "troubleshoot.offered") }).first()).toBeVisible();
  await expect(
    page.getByRole("cell", { name: de("availability", "troubleshoot.reasons.outsideWorkingHours") }).first(),
  ).toBeVisible();
  await expectNoEnglish(page, [...namespaces], fixtures);
});

test("?lang=en shows the availability page in English for a German account", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Greta Gast", "i18navlang");
  await makeGerman(email);
  await page.goto("/availability?lang=en");
  const bar = page.locator('[data-shell="top-bar"]');
  await expect(bar.getByRole("heading", { name: "Availability", level: 1 })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Schedule", exact: true })).toBeVisible();
});
