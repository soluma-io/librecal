import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  configureProfile,
  createEventType,
  execSql,
  firstSlotButton,
  guardBrowserErrors,
  pickFirstAvailableDay,
  signUpVerified,
} from "./helpers";
import { uniqueEmail } from "./mailpit";

guardBrowserErrors();

test("a new account sees the set-up checklist and no quick-action buttons", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Nia New", "home");
  const main = page.locator("[data-shell=main]");
  await expect(page.locator("[data-shell=top-bar] h1")).toHaveText("Home");
  const list = main.getByRole("list", { name: "Get set up" });
  await expect(main.getByRole("heading", { name: "Get set up" })).toBeVisible();
  // Five steps: the email is verified already, the rest are open.
  await expect(list.getByRole("listitem")).toHaveCount(5);
  await expect(list.getByRole("listitem").filter({ hasText: "Verify your email address" })).toContainText("Done");
  await expect(list.getByRole("link", { name: "Choose username" })).toHaveAttribute("href", "/settings/profile");
  await expect(list.getByRole("link", { name: "Create event type" })).toHaveAttribute("href", "/event-types/new");
  await expect(list.getByRole("link", { name: "Connect a calendar" })).toHaveAttribute("href", "/settings/calendars");
  // No New event type or Copy link button in the main view; those live in the bar and the account menu.
  await expect(main.getByRole("link", { name: /New event type/ })).toHaveCount(0);
  await expect(main.getByRole("button", { name: /Copy/ })).toHaveCount(0);
  await list.getByRole("link", { name: "Connect a calendar" }).click();
  await expect(page).toHaveURL(/\/settings\/calendars/);
});

async function hostWithOneBooking(page: Page, browser: Browser) {
  const email = await signUpVerified(page, "Hana Host", "homebk");
  const username = `hana${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Istanbul");
  await createEventType(page, "Intro call", { minNotice: "0" });
  const context = await browser.newContext({ timezoneId: "Europe/Istanbul", locale: "en-US" });
  const guest = await context.newPage();
  await guest.goto(`/${username}/intro-call`);
  await pickFirstAvailableDay(guest);
  await (await firstSlotButton(guest)).click();
  await guest.getByLabel("Your name").fill("Bob Booker");
  await guest.getByLabel("Email").fill(uniqueEmail("booker"));
  await guest.getByRole("button", { name: "Confirm booking" }).click();
  await expect(guest.getByRole("heading", { name: /You are scheduled/ })).toBeVisible({ timeout: 20_000 });
  await context.close();
  // The first free slot can be days away; the home list shows today and tomorrow, so move it near.
  const host = `(SELECT id FROM "user" WHERE email = $1)`;
  await execSql(`UPDATE booking SET start_at = now() + interval '3 hours', end_at = now() + interval '3 hours 30 minutes' WHERE organizer_id = ${host}`, [email]);
  await execSql(`UPDATE booking_host SET blocked_start = now() + interval '3 hours', blocked_end = now() + interval '3 hours 30 minutes' WHERE user_id = ${host}`, [email]);
}

test("with a booking: four tiles, and an upcoming row opens the booking sheet", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await hostWithOneBooking(page, browser);
  await page.goto("/dashboard");
  const main = page.locator("[data-shell=main]");
  const tiles = main.getByLabel("At a glance");
  for (const label of ["Today", "This week", "Needs confirmation", "No-shows"]) await expect(tiles.getByText(label).first()).toBeVisible();
  await expect(main.getByRole("link", { name: /New event type/ })).toHaveCount(0);
  const row = main.locator("a[href*='/bookings?booking=']").first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(/\/bookings\?booking=/);
  await expect(page.locator("[data-shell=sheet]")).toContainText("Bob Booker");
  // It lands on Bookings, the Upcoming tab picked: a tab of the page, not a child in the menu.
  await expect(page.locator("[data-shell=top-bar] h1")).toHaveText("Bookings");
  await expect(page.locator("[data-shell=view-row]").getByRole("link", { name: /^Upcoming/ })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("[data-shell=panel]").first().getByRole("link", { name: /^Upcoming/ })).toHaveCount(0);
});
