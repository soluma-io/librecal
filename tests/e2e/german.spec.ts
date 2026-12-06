import { expect, test, type Browser, type Page } from "@playwright/test";
import { configureProfile, createEventType, signUpVerified } from "./helpers";
import { de, expectNoEnglish, expectNoEnglishText, makeGerman } from "./i18n";
import { uniqueEmail, waitForEmail } from "./mailpit";

test.describe.configure({ timeout: 180_000 });

const WEEKDAY_DE = /Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag/;
// The booking title is written by the host (default "<event> between <host> and <booker>") and stays as written.
const TITLE = "Erstberatung between Max Gastgeber and Erika Musterfrau";
const FIXTURES = [TITLE, "Max Gastgeber", "Erika Musterfrau", "Erstberatung", "Europe/Berlin", "Europe Berlin"];

async function host(page: Page, german: boolean) {
  const email = await signUpVerified(page, "Max Gastgeber", "de-host");
  const username = `dehost${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Berlin");
  await createEventType(page, "Erstberatung", { minNotice: "0" });
  if (german) await makeGerman(email);
  return { email, username };
}

async function bookInGerman(browser: Browser, url: string, locale: string) {
  const ctx = await browser.newContext({ locale, timezoneId: "Europe/Berlin" });
  const booker = await ctx.newPage();
  await booker.goto(url);
  await expect(booker.locator("html")).toHaveAttribute("lang", "de");
  await expectNoEnglish(booker, ["booking", "common", "ui"], FIXTURES);
  const calendar = booker.getByRole("region", { name: de("booking", "calendar.chooseDate") });
  const available = calendar.getByRole("group", { name: de("booking", "calendar.days") }).locator("button:not([disabled])");
  for (let i = 0; i < 3; i++) {
    await expect(calendar).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
    if ((await available.count()) > 0) break;
    await booker.getByRole("button", { name: de("booking", "calendar.nextMonth") }).click();
  }
  await available.first().click();
  await booker.getByRole("region", { name: de("booking", "calendar.chooseTime") }).locator("li button").first().click();
  const email = uniqueEmail("de-booker");
  await booker.getByLabel(de("booking", "form.name")).fill("Erika Musterfrau");
  await booker.getByLabel(de("booking", "form.email")).fill(email);
  await booker.getByRole("button", { name: de("booking", "form.confirm") }).click();
  await expect(booker.getByRole("heading", { name: de("manage", "heading.scheduled") })).toBeVisible();
  await expectNoEnglish(booker, ["manage", "common", "ui"], [...FIXTURES, email]);
  await ctx.close();
  return email;
}

test("a German booker books in German and gets a German email; a German host gets a German email", async ({ browser, page }) => {
  const h = await host(page, true);
  const bookerEmail = await bookInGerman(browser, `/${h.username}/erstberatung`, "de-DE");
  const toBooker = await waitForEmail(bookerEmail, /^Bestätigt: /);
  expect(toBooker.subject).toMatch(WEEKDAY_DE);
  expect(toBooker.text).toContain("Zeitzone:");
  expectNoEnglishText(toBooker.text, ["email"], [...FIXTURES, bookerEmail]);
  const toHost = await waitForEmail(h.email, /^Bestätigt: /);
  expect(toHost.subject).toMatch(WEEKDAY_DE);
  expectNoEnglishText(toHost.text, ["email"], [...FIXTURES, bookerEmail]);
});

test("an English host and a German booker: each gets their own language", async ({ browser, page }) => {
  const h = await host(page, false);
  const bookerEmail = await bookInGerman(browser, `/${h.username}/erstberatung`, "de-DE");
  expect((await waitForEmail(bookerEmail, /^Bestätigt: /)).subject).toMatch(WEEKDAY_DE);
  expect((await waitForEmail(h.email, /^Confirmed: /)).subject).not.toMatch(WEEKDAY_DE);
});

test("?lang=de with an en-US browser gives a German page and a German booker email", async ({ browser, page }) => {
  const h = await host(page, false);
  const bookerEmail = await bookInGerman(browser, `/${h.username}/erstberatung?lang=de`, "en-US");
  const toBooker = await waitForEmail(bookerEmail, /^Bestätigt: /);
  expectNoEnglishText(toBooker.text, ["email"], [...FIXTURES, bookerEmail]);
});

test("English stays English", async ({ browser }) => {
  const en = await browser.newContext({ locale: "en-US" });
  const page = await en.newPage();
  await page.goto("/login");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await en.close();
});
