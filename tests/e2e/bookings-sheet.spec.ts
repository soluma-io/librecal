import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  configureProfile,
  createEventType,
  firstSlotButton,
  guardBrowserErrors,
  pickFirstAvailableDay,
  signUpVerified,
} from "./helpers";
import { uniqueEmail } from "./mailpit";

guardBrowserErrors();

/** A host with one event type and one guest booking ("Looking forward to it"). */
async function hostWithOneBooking(page: Page, browser: Browser, options: { confirm?: boolean } = {}) {
  await signUpVerified(page, "Hana Host", "sheet");
  const username = `hana${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Istanbul");
  await createEventType(page, "Intro call", { minNotice: "0" });
  if (options.confirm) {
    await page.getByRole("link", { name: "Intro call", exact: true }).click();
    await expect(page.locator("[data-shell=top-bar]")).toContainText("Intro call");
    await page.getByRole("navigation", { name: "Event type settings" }).getByRole("link", { name: "Privacy & security" }).click();
    await page.getByLabel("Requires confirmation").check();
    await page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Event type saved.")).toBeVisible();
  }
  const context = await browser.newContext({ timezoneId: "Europe/Istanbul", locale: "en-US" });
  const guest = await context.newPage();
  await guest.goto(`/${username}/intro-call`);
  await pickFirstAvailableDay(guest);
  await (await firstSlotButton(guest)).click();
  await guest.getByLabel("Your name").fill("Bob Booker");
  await guest.getByLabel("Email").fill(uniqueEmail("booker"));
  await guest.getByRole("button", { name: "Add a note" }).click();
  await guest.getByLabel("Notes (optional)").fill("Looking forward to it");
  await guest.getByRole("button", { name: options.confirm ? "Request booking" : "Confirm booking" }).click();
  await expect(guest.getByRole("heading", { name: /You are scheduled|Waiting for the host/ })).toBeVisible();
  await context.close();
}

test("Bookings is one menu item; its views are tabs, Filter sets chips, a row opens the sheet with its footer", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await hostWithOneBooking(page, browser);
  await page.goto("/bookings");
  const bar = page.locator("[data-shell=top-bar]");
  await expect(bar.getByRole("heading", { name: "Bookings", level: 1 })).toBeVisible();
  await expect(bar.getByRole("link", { name: /New booking/ })).toHaveCount(0);
  // The menu: one Bookings item, no children, and no count: a confirmed booking does not need you.
  const panel = page.locator("[data-shell=panel]").first();
  await expect(panel.locator("[aria-current=page]")).toHaveText(/^Bookings$/);
  for (const name of ["Upcoming", "Unconfirmed", "Past", "Cancelled"]) await expect(panel.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveCount(0);
  // The view row: the four tabs on the left, Upcoming picked with its count; Filter at the end.
  const row = page.locator("[data-shell=view-row]");
  const tabs = row.getByRole("navigation", { name: "Bookings" });
  await expect(tabs.getByRole("link")).toHaveText([/^Upcoming\s*1$/, /^Unconfirmed$/, /^Past$/, /^Cancelled$/]);
  await expect(tabs.getByRole("link", { name: /^Upcoming/ })).toHaveAttribute("aria-current", "page");
  await expect(row.getByRole("button", { name: "Filter" })).toBeVisible();
  // "Times in" is the list's first line, no longer in the row.
  await expect(row).not.toContainText("Times in");
  await expect(page.getByTestId("times-in")).toHaveText(/^Times in .*Istanbul/);
  const sheet = page.locator("[data-shell=sheet]");
  await expect(sheet).toBeVisible(); // the first booking is open by default at wide
  expect((await sheet.boundingBox())!.width).toBe(400);
  await expect(sheet.getByText("Notes", { exact: true })).toBeVisible();
  await expect(sheet.getByText("“Looking forward to it”")).toBeVisible();
  // The footer's way back says Close: a bare "Cancel" there read as cancelling the booking.
  const foot = sheet.locator("[data-shell=sheet-foot]");
  await expect(foot.locator("[data-sheet-cancel]")).toHaveText("Close");
  await expect(foot.getByRole("link", { name: "Cancel", exact: true })).toHaveCount(0);
  // Cancelling is in the footer's ⋮; Escape belongs to an open dialog first.
  await foot.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Cancel booking" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(sheet).toBeVisible();
  // The sheet stays put while the list scrolls; the page's footer sits beside it.
  await page.mouse.move(700, 450);
  await page.mouse.wheel(0, 2000);
  expect((await sheet.boundingBox())!.y).toBe(0);
  const footer = (await page.locator("footer").boundingBox())!;
  expect(footer.x + footer.width).toBeLessThanOrEqual(1040);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/booking=none/);
  await expect(sheet).toHaveCount(0);
  await page.getByRole("link", { name: /Bob Booker/ }).first().click();
  await expect(sheet).toBeVisible();
  await sheet.locator("[data-shell=sheet-head]").getByRole("link", { name: "Close" }).click(); // the X
  await expect(sheet).toHaveCount(0);
  await page.getByRole("link", { name: /Bob Booker/ }).first().click();
  await foot.getByRole("link", { name: "Close" }).click(); // the footer's Close: back to the list, the booking untouched
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Bob Booker/ }).first()).toBeVisible();
  // Filter: a value picked shows as a chip; its X clears it; the tab survives.
  await page.goto("/bookings?tab=past");
  await row.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("combobox", { name: "Event type" }).click();
  await page.getByRole("option", { name: "Intro call" }).click();
  await expect(page).toHaveURL(/tab=past&eventType=/);
  const chips = page.locator("[data-shell=view-chips]");
  await expect(chips.locator("[data-shell=view-chip]")).toHaveText(["Event type: Intro call"]);
  await expect(row.getByRole("button", { name: "Filter, 1 applied" })).toBeVisible();
  await expect(page.getByText("No past bookings match these filters.")).toBeVisible();
  await chips.getByRole("link", { name: "Clear Event type" }).click();
  await expect(page).toHaveURL(/\/bookings\?tab=past$/);
  await expect(chips).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/bookings");
  await expect(sheet).toBeHidden();
  // On a phone Filter is its icon, named for screen readers.
  await expect(row.getByRole("button", { name: "Filter" })).toBeVisible();
  expect((await row.getByRole("button", { name: "Filter" }).boundingBox())!.width).toBeLessThanOrEqual(32);
  await page.getByRole("link", { name: /Bob Booker/ }).first().click();
  await expect(sheet).toBeVisible();
  expect((await sheet.boundingBox())!.width).toBe(390);
});

test("Unconfirmed: Accept is the footer action and Mod+Enter runs it", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await hostWithOneBooking(page, browser, { confirm: true });
  await page.goto("/bookings?tab=unconfirmed");
  // The menu counts the request once: Upcoming already holds it.
  await expect(page.locator("[data-shell=panel]").first().locator("[aria-current=page]")).toHaveText(/^Bookings\s*1\b/);
  const action = page.locator("[data-shell=sheet-foot] [data-sheet-action]");
  await expect(action).toHaveText(/Accept/);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByText(/accepted/i)).toBeVisible();
});
