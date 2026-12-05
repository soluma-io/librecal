import { mkdirSync } from "node:fs";
import path from "node:path";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { waitForHydration } from "../../tests/e2e/helpers";
import { midMorningZone, ROOT, seed, signUp } from "./demo";

const OUT = path.join(ROOT, "docs/images");
const EMAIL = "alex.rivera@demo.opencalendar.test";
const USERNAME = "alex";
/** What the screenshots show instead of the local address. */
const SHOWN_HOST = "cal.example.com";

const TZ = midMorningZone();
test.use({ timezoneId: TZ });

/**
 * Captures the viewport (or `crop`, with a margin) after hiding dev-only chrome and showing a
 * production-like address.
 */
async function shot(page: Page, name: string, crop?: Locator) {
  // Edit the DOM only once React owns it: text swapped before hydration is a hydration mismatch.
  await page.waitForFunction(() => {
    const main = document.querySelector("main");
    return !!main && Object.keys(main).some((key) => key.startsWith("__reactFiber$"));
  });
  // Every app frame: the embed preview nests the app, dev indicator included. (Skip the email
  // preview's script-less sandboxed srcdoc frame: nothing can be injected there, and it has no indicator.)
  const origin = new URL(page.url()).origin;
  for (const frame of page.frames().filter((f) => f.url().startsWith(origin))) {
    await frame.addStyleTag({ content: "nextjs-portal{display:none!important} *{caret-color:transparent!important}" }).catch(() => undefined);
  }
  await page.evaluate((host) => {
    const local = window.location.host;
    const swap = (value: string) => value.replaceAll(`http://${local}`, `https://${host}`).replaceAll(local, host);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue?.includes(local)) node.nodeValue = swap(node.nodeValue);
    }
    for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")) {
      if (field.value.includes(local)) field.value = swap(field.value);
    }
  }, SHOWN_HOST);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const box = crop ? await crop.boundingBox() : null;
  const margin = 32;
  const clip = box ? { x: Math.max(0, box.x - margin), y: Math.max(0, box.y - margin), width: box.width + 2 * margin, height: box.height + 2 * margin } : undefined;
  await page.screenshot({ path: path.join(OUT, `${name}.png`), caret: "initial", animations: "disabled", clip });
}

async function guestPage(browser: Browser, viewport = { width: 1440, height: 900 }, scale = 1.5) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, timezoneId: TZ, locale: "en-US", colorScheme: "light" });
  return { context, page: await context.newPage() };
}

test("README screenshots", async ({ page, browser }) => {
  mkdirSync(OUT, { recursive: true });
  seed("--reset", EMAIL, USERNAME);
  await signUp(page, "Alex Rivera", EMAIL);
  seed(EMAIL, USERNAME, TZ);

  // A routing form through the real UI (its editor payload is easiest to build there).
  await page.goto("/routing-forms/new");
  await waitForHydration(page);
  await page.getByLabel("Name", { exact: true }).fill("Lead intake");
  await page.locator("[data-shell=top-bar]").getByRole("button", { name: "Create form" }).click();
  await expect(page).toHaveURL(/\/routing-forms\/(?!new$)[^/]+$/);

  const topBar = page.locator("[data-shell=top-bar] h1");

  // Home, light and dark.
  await page.goto("/dashboard");
  await expect(topBar).toHaveText("Home");
  await shot(page, "dashboard");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await shot(page, "dashboard-dark");
  await page.emulateMedia({ colorScheme: "light" });

  // Bookings: the upcoming list with the first booking's sheet open beside it.
  await page.goto("/bookings");
  await expect(topBar).toHaveText("Upcoming");
  await page.locator("[data-shell=main] a[href*='booking=']").first().click();
  await expect(page.locator("[data-shell=sheet]:visible")).toBeVisible();
  await shot(page, "bookings");

  await page.goto("/event-types");
  await expect(page.getByRole("link", { name: "Product demo", exact: true })).toBeVisible();
  await shot(page, "event-types");

  // Availability opens the default schedule; the other schedules are panel children.
  await page.goto("/availability");
  await expect(page.locator("[data-shell=top-bar]").getByRole("button", { name: "Save" })).toBeVisible();
  await shot(page, "availability");

  // Embed sheet: inline with the live preview, then the email embed.
  await page.goto("/event-types");
  await page.getByRole("button", { name: "More actions for Product demo" }).click();
  await page.getByRole("menuitem", { name: "Embed" }).click();
  const dialog = page.locator("[data-shell=sheet]:visible");
  await expect(
    dialog.frameLocator('iframe[title="Preview of the Product demo embed"]').frameLocator("iframe").first().getByRole("heading", { name: "Product demo" }),
  ).toBeVisible({ timeout: 30_000 });
  await shot(page, "embed-builder");
  await dialog.getByRole("link", { name: "Email", exact: true }).click();
  // The week starts today; on a weekend it may have no free day yet, so move on a week.
  const openDays = dialog.getByRole("group", { name: "Days" }).locator("button[data-day]:not([disabled])");
  for (let i = 0; i < 3; i++) {
    await page.waitForLoadState("networkidle");
    await expect(dialog.locator("[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 });
    if ((await openDays.count()) > 0) break;
    await dialog.getByRole("button", { name: "Next week" }).click();
  }
  await openDays.first().click();
  const chips = dialog.locator("[data-slot-start]");
  await expect(chips.first()).toBeVisible();
  for (const i of [0, 2, 4]) await chips.nth(i).click();
  await dialog.getByLabel("Message (optional)").fill("Here are a few times that work for me. Pick whichever suits you!");
  await shot(page, "email-embed");

  // What invitees see: the booking page (month with a day open) and the week layout.
  const guest = await guestPage(browser);
  // Late in the month, open the next one so the calendar isn't mostly past days.
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(Date.now()).split("-").map(Number);
  const nextMonth = `${month === 12 ? year + 1 : year}-${String((month % 12) + 1).padStart(2, "0")}`;
  await guest.page.goto(`/${USERNAME}/demo${day > 20 ? `?month=${nextMonth}` : ""}`);
  const calendar = guest.page.locator('section[aria-label="Choose a date"]');
  await expect(calendar).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  await calendar.getByRole("group", { name: "Days" }).locator("button:not([disabled])").first().click();
  await expect(guest.page.locator('section[aria-label="Choose a time"] li button').first()).toBeVisible();
  await shot(guest.page, "booking-page", guest.page.locator("main [data-slot=card]").first());
  await guest.page.goto(`/${USERNAME}/demo?layout=week`);
  await expect(guest.page.getByRole("group", { name: "Week" })).toBeVisible();
  const weekSection = guest.page.locator('section[aria-label="Choose a date and time"]');
  await expect(weekSection).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  // On a weekend the current week is all past; show the next one.
  if (await guest.page.getByText("No times available this week").isVisible()) {
    await guest.page.getByRole("button", { name: "Next week" }).click();
    await expect(weekSection).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
    await expect(guest.page.getByText("No times available this week")).toBeHidden();
  }
  await shot(guest.page, "booking-week", guest.page.locator("main [data-slot=card]").first());
  await guest.context.close();

  // Phones.
  const phone = await guestPage(browser, { width: 390, height: 844 }, 3);
  await phone.page.goto(`/${USERNAME}/demo`);
  await expect(phone.page.locator('section[aria-label="Choose a date"]')).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  await shot(phone.page, "mobile-booking");
  await phone.context.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await expect(topBar).toHaveText("Home");
  await shot(page, "mobile-dashboard");
});
