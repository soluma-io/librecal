import { expect, test } from "@playwright/test";
import { guardBrowserErrors } from "./helpers";
import { closeWorldPool, seed, sql, type World } from "./world";

guardBrowserErrors();

/**
 * Settings > Payments lists every payment charged at another amount than its price (PAY-003).
 * "Open booking" opens that booking for the administrator, though they don't host it: its details
 * and payment, read-only, with "Mark as checked".
 */

let world: World;
test.beforeAll(async ({ browser }) => {
  world = await seed(browser);
});
test.afterAll(closeWorldPool);

test("an administrator opens the booking of a payment to review, which someone else hosts", async ({ browser }) => {
  // The world's consultation paid 45 instead of 50, hosted by the manager.
  const [paid] = await sql<{ uid: string }>(
    `SELECT b.uid FROM booking b JOIN payment p ON p.booking_id = b.id WHERE b.organizer_id = $1 AND p.expected_amount IS NOT NULL`,
    [world.ids.manager],
  );
  const context = await browser.newContext({ storageState: world.state.admin, locale: "en-US" });
  const page = await context.newPage();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings/payments");
    const item = page.getByTestId("payments-to-review").getByRole("listitem").filter({ has: page.locator(`a[href*="${paid.uid}"]`) });
    await item.getByRole("link", { name: "Open booking" }).click();
    await expect(page).toHaveURL(new RegExp(`/bookings\\?booking=${paid.uid}$`));
    const sheet = page.locator("[data-shell=sheet]");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Consultation with Priya Nair" })).toBeVisible();
    await expect(sheet).toContainText("Luis Vega");
    await expect(sheet.getByRole("button", { name: "Mark as checked" })).toBeVisible();
    // None of the hosts' actions: no footer with Accept, Join or the ⋮ menu.
    await expect(sheet.locator("[data-shell=sheet-foot]")).toHaveCount(0);
  }
  await context.close();
});

test("a member's link to someone else's booking opens nothing", async ({ browser }) => {
  const [paid] = await sql<{ uid: string }>(
    `SELECT b.uid FROM booking b JOIN payment p ON p.booking_id = b.id WHERE b.organizer_id = $1 AND p.expected_amount IS NOT NULL`,
    [world.ids.manager],
  );
  const context = await browser.newContext({ storageState: world.state.member, locale: "en-US" });
  const page = await context.newPage();
  await page.goto(`/bookings?booking=${paid.uid}`);
  await expect(page.locator("[data-shell=top-bar]").getByRole("heading", { name: "Bookings", level: 1 })).toBeVisible();
  await expect(page.getByText("Consultation with Priya Nair")).toHaveCount(0);
  await context.close();
});
