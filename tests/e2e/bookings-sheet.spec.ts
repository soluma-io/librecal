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
    await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Advanced" }).click();
    await page.getByLabel("Requires confirmation").check();
    await page.getByRole("button", { name: "Save changes" }).click();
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

test("the top bar names the tab, the view row filters, a row opens the sheet with its footer", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await hostWithOneBooking(page, browser);
  await page.goto("/bookings");
  const bar = page.locator("[data-shell=top-bar]");
  await expect(bar.getByRole("heading", { name: "Upcoming", level: 1 })).toBeVisible();
  await expect(bar.getByRole("link", { name: /New booking/ })).toHaveCount(0);
  await expect(page.locator("[data-shell=view-row]")).toContainText("Times in");
  const sheet = page.locator("[data-shell=sheet]");
  await expect(sheet).toBeVisible(); // the first booking is open by default at wide
  expect((await sheet.boundingBox())!.width).toBe(400);
  await expect(sheet.getByText("Notes", { exact: true })).toBeVisible();
  await expect(sheet.getByText("“Looking forward to it”")).toBeVisible();
  // The rest is in the footer's ⋮; Escape belongs to an open dialog first.
  await sheet.locator("[data-shell=sheet-foot]").getByRole("button", { name: "More actions" }).click();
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
  await sheet.getByRole("link", { name: "Close" }).click(); // the X
  await expect(sheet).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/bookings");
  await expect(sheet).toBeHidden();
  await page.getByRole("link", { name: /Bob Booker/ }).first().click();
  await expect(sheet).toBeVisible();
  expect((await sheet.boundingBox())!.width).toBe(390);
});

test("Unconfirmed: Accept is the footer action and Mod+Enter runs it", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await hostWithOneBooking(page, browser, { confirm: true });
  await page.goto("/bookings?tab=unconfirmed");
  const action = page.locator("[data-shell=sheet-foot] [data-sheet-action]");
  await expect(action).toHaveText(/Accept/);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByText(/accepted/i)).toBeVisible();
});
