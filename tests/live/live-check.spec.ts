import { type Browser, expect, type Page, test } from "@playwright/test";
import { firstSlotButton, pickFirstAvailableDay } from "../e2e/helpers";

/**
 * Live check: proves a running instance works end to end, with nothing but its URL and a test
 * account. Signs in, opens the account's booking page as a guest, books the first free slot, finds
 * the booking under Bookings and cancels it. Also asks /api/health/ready and /api/health/worker.
 *
 * BASE_URL                the instance, e.g. https://cal.example.com (playwright.live.config.ts)
 * LIVE_CHECK_EMAIL        the test account's email (password sign-in)
 * LIVE_CHECK_PASSWORD     its password
 * LIVE_CHECK_EVENT        optional: the event type's slug; default the first one on its page
 * LIVE_CHECK_GUEST_EMAIL  optional: the guest's address; default LIVE_CHECK_EMAIL
 */
const email = required("LIVE_CHECK_EMAIL");
const password = required("LIVE_CHECK_PASSWORD");
const eventSlug = process.env.LIVE_CHECK_EVENT?.trim() || undefined;
const guestEmail = process.env.LIVE_CHECK_GUEST_EMAIL?.trim() || email;

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} (see docs/04-development/live-check.md)`);
  return value;
}

test("the instance is ready and its worker is running", async ({ request }) => {
  const ready = await request.get("/api/health/ready");
  expect(ready.status(), await ready.text()).toBe(200);
  expect(await ready.json()).toMatchObject({ status: "ok" });
  const worker = await request.get("/api/health/worker");
  expect(worker.status(), await worker.text()).toBe(200);
});

test("sign in, book as a guest, see it in Bookings and cancel it", async ({ page, browser }) => {
  await signIn(page);
  const username = await accountUsername(page);

  // A unique guest name finds this run's booking among any others.
  const guestName = `Live check ${new Date().toISOString().slice(0, 16).replace("T", " ")} ${Math.random().toString(36).slice(2, 6)}`;
  const booked = await bookAsGuest(browser, username, guestName);
  let cancelled = false;
  try {
    await page.goto("/bookings");
    const row = page.getByRole("link", { name: new RegExp(`with ${escape(guestName)}`) });
    await expect(row).toBeVisible();
    await row.click();
    const sheet = page.locator("[data-shell=sheet]");
    await expect(sheet.getByText(guestName).first()).toBeVisible();
    await sheet.locator("[data-shell=sheet-foot]").getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Cancel booking" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel(/Reason for cancelling/).fill("Live check");
    await dialog.getByRole("button", { name: "Cancel booking" }).click();
    await expect(page.getByText("Booking cancelled. The invitee has been notified.")).toBeVisible();
    cancelled = true;
  } finally {
    // If the host side failed, cancel through the guest's own manage page so no test booking stays.
    if (!cancelled) await cancelAsGuest(booked.page).catch(() => undefined);
    await booked.context.close();
  }
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
}

/** The account's username, read from Settings > Profile. */
async function accountUsername(page: Page): Promise<string> {
  await page.goto("/settings/profile");
  const field = page.getByLabel("Username");
  await expect(field).not.toHaveValue("");
  return field.inputValue();
}

/** Opens the booking page in a fresh browser (no session) and books the first free slot. */
async function bookAsGuest(browser: Browser, username: string, guestName: string) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    if (eventSlug) {
      await page.goto(`/${username}/${eventSlug}`);
    } else {
      await page.goto(`/${username}`);
      const events = page.locator(`main a[href^="/${username}/"]`);
      await expect(events.first(), `no event type on /${username}`).toBeVisible();
      await events.first().click();
      await expect(page).toHaveURL(new RegExp(`/${username}/[^/?]+`));
    }
    await pickFirstAvailableDay(page);
    await (await firstSlotButton(page)).click();
    await page.getByLabel("Your name").fill(guestName);
    await page.getByLabel("Email").fill(guestEmail);
    await page.getByRole("button", { name: "Confirm booking" }).click();
    await expect(page).toHaveURL(/\/booking\/[A-Za-z0-9_-]+\?token=.+/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "You are scheduled" })).toBeVisible();
    return { context, page };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function cancelAsGuest(page: Page) {
  await page.reload();
  await page.getByRole("button", { name: "Cancel booking" }).click();
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(page.getByRole("heading", { name: "This booking is cancelled" })).toBeVisible();
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
