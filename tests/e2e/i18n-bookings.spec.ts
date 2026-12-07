import { expect, test } from "@playwright/test";
import { configureProfile, createEventType, firstSlotButton, pickFirstAvailableDay, signUpVerified } from "./helpers";
import { de, expectNoEnglish, makeGerman } from "./i18n";
import { uniqueEmail } from "./mailpit";

test.describe.configure({ timeout: 120_000 });

test("a German host sees the bookings tabs, the filters and a booking's sheet in German", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Gerda Gastgeber", "i18nbk");
  const username = `dbk${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Berlin");
  // Created and booked in English: the titles and answers stay as written.
  await createEventType(page, "Kennenlernen", { minNotice: "0" });
  const context = await browser.newContext({ timezoneId: "Europe/Berlin", locale: "en-US" });
  const guest = await context.newPage();
  await guest.goto(`/${username}/kennenlernen`);
  await pickFirstAvailableDay(guest);
  await (await firstSlotButton(guest)).click();
  const guestEmail = uniqueEmail("buchender");
  await guest.getByLabel("Your name").fill("Erika Mustermann");
  await guest.getByLabel("Email").fill(guestEmail);
  await guest.getByRole("button", { name: "Add a note" }).click();
  await guest.getByLabel("Notes (optional)").fill("Ich freue mich darauf");
  await guest.getByRole("button", { name: "Confirm booking" }).click();
  await expect(guest.getByRole("heading", { name: /You are scheduled/ })).toBeVisible();
  await context.close();

  await makeGerman(email);
  const fixtures = ["Kennenlernen between Gerda Gastgeber and Erika Mustermann", "Kennenlernen", "Erika Mustermann", "Gerda Gastgeber", guestEmail, email, username, "Europe/Berlin", "Ich freue mich darauf", "{event} between {host} and {attendee}"];

  // The tabs, the view row, the list's first line and the open sheet.
  await page.goto("/bookings");
  const bar = page.locator('[data-shell="top-bar"]');
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(de("shell", "nav.bookings"));
  const row = page.locator('[data-shell="view-row"]');
  const tabs = row.getByRole("navigation", { name: de("shell", "nav.bookings") });
  await expect(tabs.getByRole("link")).toHaveText([
    new RegExp(`^${de("bookings", "tabs.upcoming")}\\s*1$`),
    de("bookings", "tabs.unconfirmed"),
    de("bookings", "tabs.past"),
    de("bookings", "tabs.cancelled"),
  ]);
  await expect(page.getByTestId("times-in")).toContainText(de("bookings", "page.timesIn").replace("{zone}", "Europe/Berlin"));
  // Filter opens the three filters, labelled in German.
  await row.getByRole("button", { name: de("bookings", "filters.filter") }).click();
  await expect(page.getByRole("combobox", { name: de("bookings", "filters.eventType") })).toBeVisible();
  await expect(page.getByRole("button", { name: `${de("bookings", "filters.date")} ${de("bookings", "filters.any")}` })).toBeVisible();
  await expectNoEnglish(page, ["bookings", "shell", "ui", "common"], fixtures);
  await page.keyboard.press("Escape");
  const sheet = page.locator('[data-shell="sheet"]');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(de("bookings", "details.notes"), { exact: true })).toBeVisible();
  await expect(sheet).toContainText(de("bookings", "details.eventType"));
  await expectNoEnglish(page, ["bookings", "shell", "ui", "common"], fixtures);

  // The sheet's menu and the cancel dialog.
  await sheet.locator('[data-shell="sheet-foot"]').getByRole("button", { name: de("common", "moreActions") }).click();
  await expect(page.getByRole("menuitem", { name: de("bookings", "menu.reschedule") })).toBeVisible();
  await page.getByRole("menuitem", { name: de("bookings", "menu.cancel") }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("heading", { name: de("bookings", "cancelDialog.title") })).toBeVisible();
  await expect(dialog.getByText(de("bookings", "cancelDialog.body").replace("{name}", "Erika Mustermann"))).toBeVisible();
  await dialog.getByRole("button", { name: de("bookings", "cancelDialog.back") }).click();
  await expect(dialog).toHaveCount(0);

  // The other tabs and their empty states; the top bar keeps naming Bookings.
  for (const tab of ["unconfirmed", "past", "cancelled"] as const) {
    await tabs.getByRole("link", { name: de("bookings", `tabs.${tab}`) }).click();
    await expect(page).toHaveURL(new RegExp(`tab=${tab}`));
    await expect(tabs.getByRole("link", { name: de("bookings", `tabs.${tab}`) })).toHaveAttribute("aria-current", "page");
    await expect(bar.getByRole("heading", { level: 1 })).toHaveText(de("shell", "nav.bookings"));
    await expect(page.getByText(de("bookings", `page.empty.${tab}`))).toBeVisible();
    await expectNoEnglish(page, ["bookings", "shell", "ui", "common"], fixtures);
  }

  // A filter in use is a German chip, with Reset.
  await page.goto("/bookings?tab=past&from=2026-09-29&to=2026-10-12");
  const chips = page.locator('[data-shell="view-chips"]');
  await expect(chips.locator('[data-shell="view-chip"]')).toHaveText([`${de("bookings", "filters.date")}: 29. Sept. bis 12. Okt. 2026`]);
  await expect(chips.getByRole("link", { name: de("ui", "viewRow.reset"), exact: true })).toHaveAttribute("href", "/bookings?tab=past");
  await expect(page.getByText(de("bookings", "page.emptyFiltered.past"))).toBeVisible();
  await expectNoEnglish(page, ["bookings", "shell", "ui", "common"], fixtures);
});

test("?lang=en shows the bookings page in English for a German account", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Greta Gast", "i18nbklang");
  await makeGerman(email);
  await page.goto("/bookings?lang=en");
  await expect(page.locator('[data-shell="top-bar"]').getByRole("heading", { level: 1 })).toHaveText("Bookings");
  await expect(page.locator('[data-shell="view-row"]').getByRole("link", { name: "Upcoming" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("No upcoming bookings.")).toBeVisible();
});
