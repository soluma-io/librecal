import { type Browser, expect, type Page, test } from "@playwright/test";
import { configureProfile, createEventType, execSql, firstSlotButton, guardBrowserErrors, pickFirstAvailableDay, queryValue, signUpVerified } from "./helpers";
import { uniqueEmail, waitForEmail } from "./mailpit";

/**
 * Paid bookings (PAY-002…005) end to end, against the fake Stripe in fake-stripe-server.ts: the
 * app runs with STRIPE_SECRET_KEY=sk_test_e2e_fake, STRIPE_WEBHOOK_SECRET=whsec_e2e_fake and
 * STRIPE_API_BASE pointing at the fake (playwright.config.ts, ci.yml). The fake's checkout page
 * has Pay (sends the signed checkout.session.completed to the app) and Back.
 */

guardBrowserErrors();

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const FAKE_STRIPE = process.env.STRIPE_API_BASE ?? `http://localhost:${process.env.FAKE_STRIPE_PORT ?? "12112"}`;
const CHECKOUT = new RegExp(`^${escapeRegExp(FAKE_STRIPE)}/pay/(cs_test_[A-Za-z0-9_]+)$`);
const BOOKING_PAGE = /\/booking\/[A-Za-z0-9_-]+\?token=[^&]+/;

type RefundPolicy = { kind: "full" } | { kind: "none" } | { kind: "notice"; hours: number; latePercent: number };

/** A host whose "Intro call" costs €50.00. The price is set in the database before anyone opens the page. */
async function setupPaidHost(page: Page, refundPolicy: RefundPolicy = { kind: "full" }) {
  const hostEmail = await signUpVerified(page, "Paula Paid", "paid");
  const username = `paula${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Istanbul");
  await createEventType(page, "Intro call", { minNotice: "0" });
  await execSql(
    `UPDATE event_type SET price_amount = 5000, price_currency = 'EUR', refund_policy = $2::jsonb
     WHERE slug = 'intro-call' AND owner_user_id = (SELECT id FROM "user" WHERE email = $1)`,
    [hostEmail, JSON.stringify(refundPolicy)],
  );
  return { hostEmail, username };
}

/** A booker picks the first time and continues to the fake checkout; returns its session id. */
async function bookAndCheckout(browser: Browser, username: string) {
  const context = await browser.newContext({ timezoneId: "UTC", locale: "en-US" });
  const page = await context.newPage();
  const email = uniqueEmail("payer");
  await page.goto(`/${username}/intro-call`);
  await pickFirstAvailableDay(page);
  await (await firstSlotButton(page)).click();
  // The form names the price before the booker leaves for the checkout.
  await expect(page.getByText(/€50\.00/).first()).toBeVisible();
  await page.getByLabel("Your name").fill("Pat Payer");
  await page.getByLabel("Email").fill(email);
  await expect(page.getByRole("button", { name: "Confirm booking" })).toHaveCount(0);
  await page.getByRole("button", { name: "Continue to payment" }).click();

  await expect(page).toHaveURL(CHECKOUT, { timeout: 15_000 });
  const sessionId = CHECKOUT.exec(page.url())![1];
  await expect(page.getByText("€50.00", { exact: true })).toBeVisible();
  return { context, page, email, sessionId };
}

/** The "Payment" row of the booking page reads exactly `text`. */
async function expectPaymentRow(page: Page, text: string) {
  await expect(page.getByRole("term").filter({ hasText: /^Payment$/ })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: new RegExp(`^${escapeRegExp(text)}$`) })).toBeVisible();
}

async function payOnCheckout(page: Page) {
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await expect(page).toHaveURL(/\/booking\/[A-Za-z0-9_-]+\?token=.+&paid=1/, { timeout: 15_000 });
}

test("a booker pays on the checkout and lands on a confirmed, paid booking (PAY-002, PAY-003)", async ({ page, browser }) => {
  const { username } = await setupPaidHost(page);
  const booker = await bookAndCheckout(browser, username);

  await payOnCheckout(booker.page);
  await expect(booker.page.getByRole("heading", { name: "You are scheduled" })).toBeVisible({ timeout: 15_000 });
  await expectPaymentRow(booker.page, "€50.00 paid");
  await expect(booker.page.getByRole("link", { name: "Pay now" })).toHaveCount(0);

  // The confirmation goes out only now, and says what was paid (PAY-005).
  const confirmation = await waitForEmail(booker.email, /^Confirmed: Intro call/);
  expect(confirmation.text).toMatch(/Paid:?\s*€50\.00/);
  await booker.context.close();
});

/** Back from the checkout: the booking waits for its payment, with Pay now leading to the same checkout. */
async function backToAwaiting(booker: Awaited<ReturnType<typeof bookAndCheckout>>) {
  const p = booker.page;
  const checkoutUrl = p.url();
  await p.getByRole("button", { name: "Back" }).click();
  await expect(p).toHaveURL(BOOKING_PAGE);
  await expect(p.getByText("Awaiting payment", { exact: true })).toBeVisible();
  await expect(p.getByRole("heading", { name: "Complete your payment" })).toBeVisible();
  await expectPaymentRow(p, "€50.00 due");
  const payNow = p.getByRole("link", { name: "Pay now" });
  await expect(payNow).toHaveAttribute("href", checkoutUrl);
  // Unpaid, it can only be cancelled, not moved.
  await expect(p.getByRole("link", { name: "Reschedule" })).toHaveCount(0);

  await payNow.click();
  await expect(p).toHaveURL(checkoutUrl);
  await p.getByRole("button", { name: "Back" }).click();
  await expect(p).toHaveURL(BOOKING_PAGE);
  return new URL(p.url()).pathname.split("/")[2];
}

const bookingState = (uid: string) => queryValue<string>(`SELECT status || ':' || coalesce(cancelled_by::text, '') FROM booking WHERE uid = $1`, [uid]);
const fakeSessionStatus = async (page: Page, sessionId: string) =>
  ((await (await page.request.get(`${FAKE_STRIPE}/__sessions/${sessionId}`)).json()) as { status: string }).status;

test("back from the checkout the booking awaits payment; cancelled unpaid it is not paid (PAY-003)", async ({ page, browser }) => {
  const { username } = await setupPaidHost(page);
  const booker = await bookAndCheckout(browser, username);
  const uid = await backToAwaiting(booker);

  const p = booker.page;
  await p.getByRole("button", { name: "Cancel booking" }).click();
  // Nothing was paid, so there is nothing to give back.
  await expect(p.getByText(/You get .* back\./)).toHaveCount(0);
  await p.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(p.getByRole("heading", { name: "This booking is cancelled" })).toBeVisible();
  expect(await bookingState(uid)).toBe("cancelled:attendee");

  // The checkout is closed right away, not at the hold's end, and the payment ends unpaid.
  await expect.poll(() => fakeSessionStatus(p, booker.sessionId), { timeout: 30_000 }).toBe("expired");
  await expect(async () => {
    await p.reload();
    await expectPaymentRow(p, "Not paid");
  }).toPass({ timeout: 30_000 });
  await expect(p.getByRole("link", { name: "Pay now" })).toHaveCount(0);
  await booker.context.close();
});

test("the host sees a booking awaiting payment under Upcoming and can only cancel it, unpaid (PAY-003)", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { username } = await setupPaidHost(page);
  const booker = await bookAndCheckout(browser, username);
  const uid = await backToAwaiting(booker);

  // Upcoming lists and counts it, marked; the sheet opens on it.
  await page.goto(`/bookings?booking=${uid}`);
  const tabs = page.locator("[data-shell=view-row]").getByRole("navigation", { name: "Bookings" });
  await expect(tabs.getByRole("link", { name: /^Upcoming/ })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: /^Upcoming/ })).toHaveText(/^Upcoming\s*1$/);
  const row = page.getByRole("link", { name: /Pat Payer/ }).first();
  await expect(row.getByText("Awaiting payment", { exact: true })).toBeVisible();
  const sheet = page.locator("[data-shell=sheet]");
  await expect(sheet.getByText("€50.00, awaiting payment")).toBeVisible();
  // Not confirmed to anyone: no call to join, nothing to decide, move or reassign; only Cancel booking.
  const foot = sheet.locator("[data-shell=sheet-foot]");
  await expect(foot.getByRole("button", { name: "Join the call" })).toHaveCount(0);
  await expect(foot.getByRole("button", { name: "Accept" })).toHaveCount(0);
  await foot.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Cancel booking"]);
  await page.getByRole("menuitem", { name: "Cancel booking" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Pat Payer hasn’t paid yet. Nobody is emailed");
  await dialog.getByLabel("Reason for cancelling (kept with the booking, not sent)").fill("Double booked");
  await dialog.getByRole("button", { name: "Cancel booking" }).click();
  await expect(page.getByText("Booking cancelled. It wasn’t paid yet, so nobody was emailed and its checkout is closed.")).toBeVisible();
  expect(await bookingState(uid)).toBe("cancelled:host");

  // The checkout closes right away and nothing is refunded: nothing was paid.
  await expect.poll(() => fakeSessionStatus(page, booker.sessionId), { timeout: 30_000 }).toBe("expired");
  const refunds = (await (await page.request.get(`${FAKE_STRIPE}/__refunds`)).json()) as { payment_intent: string }[];
  expect(refunds.filter((r) => r.payment_intent === `pi_${booker.sessionId}`)).toEqual([]);
  await booker.context.close();
});

test("a checkout that expires unpaid releases the held time (PAY-003)", async ({ page, browser }) => {
  const { username } = await setupPaidHost(page);
  const booker = await bookAndCheckout(browser, username);
  const uid = await backToAwaiting(booker);

  // What Stripe sends when the checkout times out: checkout.session.expired.
  const expired = await booker.page.request.post(`${FAKE_STRIPE}/__expire/${booker.sessionId}`);
  expect(expired.status(), await expired.text()).toBe(200);
  await booker.page.reload();
  await expect(booker.page.getByRole("heading", { name: "Payment not completed" })).toBeVisible();
  await expectPaymentRow(booker.page, "Not paid");
  await expect(booker.page.getByRole("link", { name: "Pay now" })).toHaveCount(0);
  expect(await bookingState(uid)).toBe("cancelled:system");
  await booker.context.close();
});

test("a booker who cancels a paid booking under a full-refund policy gets it all back (PAY-004)", async ({ page, browser }) => {
  const { username } = await setupPaidHost(page, { kind: "full" });
  const booker = await bookAndCheckout(browser, username);
  await payOnCheckout(booker.page);
  await expectPaymentRow(booker.page, "€50.00 paid");

  const p = booker.page;
  await p.getByRole("button", { name: "Cancel booking" }).click();
  await expect(p.getByText("You get €50.00 back.")).toBeVisible();
  await p.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(p.getByRole("heading", { name: "This booking is cancelled" })).toBeVisible();

  // The refund is decided by the booking job right after the cancellation.
  await expect(async () => {
    await p.reload();
    await expectPaymentRow(p, "€50.00 paid, refunded");
  }).toPass({ timeout: 30_000 });

  // ...and sent to Stripe once, for the whole amount.
  await expect
    .poll(async () => {
      const refunds = (await (await p.request.get(`${FAKE_STRIPE}/__refunds`)).json()) as { payment_intent: string; amount: number }[];
      return refunds.filter((r) => r.payment_intent === `pi_${booker.sessionId}`).map((r) => r.amount);
    }, { timeout: 30_000 })
    .toEqual([5000]);
  await booker.context.close();
});
