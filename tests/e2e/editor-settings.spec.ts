import { expect, test } from "@playwright/test";
import { configureProfile, createEventType, guardBrowserErrors, pickFirstAvailableDay, signUpVerified, waitForHydration } from "./helpers";
import { uniqueEmail, waitForEmail, waitForEmailLink } from "./mailpit";

/**
 * Settings the event type editor gained in 0.26, set in their sections and seen by a booker: the
 * layout the page opens in, one time per day, the reply-to address, and a required reason to cancel.
 */

guardBrowserErrors();

const MANAGE_LINK = /https?:\/\/[^\s)]+\/booking\/[A-Za-z0-9_-]+\?token=[A-Za-z0-9_%-]+/;

test("opens in week, one time a day, replies to the chosen address, cancelling needs a reason", async ({ page, browser }) => {
  const hostEmail = await signUpVerified(page, "Otto Options", "options");
  const username = `otto${Date.now().toString(36)}`;
  await configureProfile(page, username, "UTC");
  await createEventType(page, "Intro call", { minNotice: "0" });
  await page.getByRole("link", { name: "Intro call", exact: true }).click();
  await expect(page).toHaveURL(/\/basics$/);
  await waitForHydration(page);

  const sections = page.getByRole("navigation", { name: "Event type settings" });
  const replyTo = uniqueEmail("replies");
  await sections.getByRole("link", { name: "Confirmation", exact: true }).click();
  await page.getByLabel("Reply-to address").fill(replyTo);
  await sections.getByRole("link", { name: "Appearance", exact: true }).click();
  await page.getByLabel("Opens in").click();
  await page.getByRole("option", { name: "Week" }).click();
  await sections.getByRole("link", { name: "Limits & buffers", exact: true }).click();
  await page.getByLabel("Only the first free time of each day").check();
  await sections.getByRole("link", { name: "Reschedule & cancel", exact: true }).click();
  await page.getByLabel("Cancellation reason").click();
  await page.getByRole("option", { name: "Required from the booker" }).click();
  // One Save keeps the settings of every section.
  await page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Event type saved." })).toBeVisible();

  const context = await browser.newContext({ timezoneId: "UTC", locale: "en-US" });
  const guest = await context.newPage();
  await guest.goto(`/${username}/intro-call`);
  // The page opens in the week layout; a link's ?layout= would still win.
  await expect(guest.getByRole("radio", { name: "Week" })).toBeChecked();
  await guest.getByRole("radio", { name: "Month" }).click();
  await pickFirstAvailableDay(guest);
  // Only the first free time of the chosen day is offered.
  const slots = guest.locator('section[aria-label="Choose a time"] li button');
  await expect(slots).toHaveCount(1);
  await slots.first().click();
  const email = uniqueEmail("booker");
  await guest.getByLabel("Your name").fill("Bea Booker");
  await guest.getByLabel("Email").fill(email);
  await guest.getByRole("button", { name: "Confirm booking" }).click();
  await expect(guest.getByRole("heading", { name: "You are scheduled" })).toBeVisible();

  // The booker's confirmation replies to the chosen address, not to the host.
  const confirmation = await waitForEmail(email, /^Confirmed: Intro call/);
  expect(confirmation.raw).toMatch(new RegExp(`^Reply-To: .*${replyTo.replace(/[.+]/g, "\\$&")}`, "mi"));
  expect(confirmation.raw).not.toMatch(new RegExp(`^Reply-To: .*${hostEmail.replace(/[.+]/g, "\\$&")}`, "mi"));

  // The booker must say why they cancel.
  await guest.goto(await waitForEmailLink(email, /^Confirmed: Intro call/, MANAGE_LINK));
  await guest.getByRole("button", { name: "Cancel booking" }).click();
  const reason = guest.getByLabel("Reason for cancelling (required)");
  await expect(reason).toHaveAttribute("required", "");
  await reason.fill("Plans changed");
  await guest.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(guest.getByRole("heading", { name: "This booking is cancelled" })).toBeVisible();
  await context.close();
});
