import { expect, type Page, test } from "@playwright/test";
import { configureProfile, createEventType, guardBrowserErrors, signUpVerified } from "./helpers";
import { de, expectNoEnglish } from "./i18n";
import { uniqueEmail } from "./mailpit";

guardBrowserErrors();
test.describe.configure({ timeout: 150_000 });

async function pickFirstDayGerman(page: Page) {
  const calendar = page.getByRole("region", { name: de("booking", "calendar.chooseDate") });
  const days = calendar.getByRole("group", { name: de("booking", "calendar.days") });
  const available = days.locator("button:not([disabled])");
  for (let i = 0; i < 3; i++) {
    await expect(calendar).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
    if ((await available.count()) > 0) break;
    await page.getByRole("button", { name: de("booking", "calendar.nextMonth") }).click();
  }
  await available.first().click();
  await expect(days.locator('button[aria-pressed="true"]')).toHaveCount(1);
}

test("a German visitor sees the profile and the booking page in German, and ?lang decides", async ({ page, browser }) => {
  await signUpVerified(page, "Gerda Gastgeber", "i18nbk");
  const username = `dbk${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Berlin");
  await createEventType(page, "Kennenlernen", { minNotice: "0" });
  const fixtures = ["Kennenlernen", "Gerda Gastgeber", "Europe/Berlin", "Europe Berlin"];

  const german = await browser.newContext({ timezoneId: "Europe/Berlin", locale: "de-DE" });
  const visitor = await german.newPage();

  // The profile lists the event types in German.
  await visitor.goto(`/${username}`);
  await expect(visitor.locator("html")).toHaveAttribute("lang", "de");
  await expect(visitor.getByText(de("booking", "profile.pickType"))).toBeVisible();
  await expectNoEnglish(visitor, ["booking", "common"], fixtures);

  // The booking page: calendar step, then the form step.
  await visitor.goto(`/${username}/kennenlernen`);
  await expect(visitor.locator("html")).toHaveAttribute("lang", "de");
  await expect(visitor.getByRole("heading", { name: de("booking", "calendar.pickDayTime") })).toBeVisible();
  await pickFirstDayGerman(visitor);
  await expectNoEnglish(visitor, ["booking", "common"], fixtures);
  await expect(visitor.getByRole("region", { name: de("booking", "calendar.chooseTime") })).toBeVisible();
  await expectNoEnglish(visitor, ["booking", "common"], fixtures);
  await visitor.getByRole("region", { name: de("booking", "calendar.chooseTime") }).locator("li button").first().click();
  await expect(visitor.getByRole("button", { name: de("booking", "form.confirm") })).toBeVisible();
  await expect(visitor.getByLabel(de("booking", "form.name"))).toBeVisible();
  await expectNoEnglish(visitor, ["booking", "common"], fixtures);

  await german.close();

  // ?lang=de in an English browser gives German; without it, English.
  const english = await browser.newContext({ timezoneId: "Europe/Berlin", locale: "en-US" });
  const guest = await english.newPage();
  await guest.goto(`/${username}/kennenlernen?lang=de`);
  await expect(guest.locator("html")).toHaveAttribute("lang", "de");
  await expect(guest.getByRole("heading", { name: de("booking", "calendar.pickDayTime") })).toBeVisible();
  // Booking from it keeps the language on the confirmation link, and the booking is stored with it.
  await pickFirstDayGerman(guest);
  await guest.getByRole("region", { name: de("booking", "calendar.chooseTime") }).locator("li button").first().click();
  await guest.getByLabel(de("booking", "form.name")).fill("Erika Mustermann");
  await guest.getByLabel(de("booking", "form.email")).fill(uniqueEmail("buchende"));
  await guest.getByRole("button", { name: de("booking", "form.confirm") }).click();
  await expect(guest).toHaveURL(/\/booking\/[^?]+\?.*lang=de/);
  await guest.goto(`/${username}`);
  await expect(guest.getByText(de("booking", "profile.pickType"))).toHaveCount(0);
  await expect(guest.getByText("Pick a meeting type")).toBeVisible();
  // The link to an event keeps the forced language.
  await guest.goto(`/${username}?lang=de`);
  await expect(guest.getByRole("link", { name: "Kennenlernen" })).toHaveAttribute("href", `/${username}/kennenlernen?lang=de`);
  await guest.goto(`/${username}/kennenlernen`);
  await expect(guest.locator("html")).toHaveAttribute("lang", "en");
  await expect(guest.getByRole("heading", { name: "Pick a day and time" })).toBeVisible();
  await english.close();
});
