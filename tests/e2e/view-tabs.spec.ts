import { randomUUID } from "crypto";
import { type Browser, type Cookie, expect as baseExpect, type Locator, type Page, test } from "@playwright/test";
import {
  configureProfile,
  createEventType,
  execSql,
  firstSlotButton,
  guardBrowserErrors,
  pickFirstAvailableDay,
  pickOption,
  signUpVerified,
} from "./helpers";
import { uniqueEmail } from "./mailpit";

/**
 * View tabs on pages that are not configuration pages: Bookings is one menu item whose views are tabs with counts,
 * filters sit behind one Filter button and show as chips, "Times in" opens the list, and on a phone the tabs scroll
 * while the end slot stays pinned. Event types and a routing form's tabs carry icons. Each case runs at 390, 768
 * and 1440 against one host set up once.
 */

guardBrowserErrors();

/** Room for a page compiled on first use when the server runs in development. */
const expect = baseExpect.configure({ timeout: 15_000 });

const stamp = Date.now().toString(36);
const TEAM = `Crew ${stamp}`;
let cookies: Cookie[] = [];
let formPath = "";

/** A guest books the first open time on the booking page at `path`; `request` when the host must confirm it. */
async function guestBooks(browser: Browser, path: string, request = false) {
  const context = await browser.newContext({ timezoneId: "Europe/Istanbul", locale: "en-US" });
  const guest = await context.newPage();
  await guest.goto(path);
  await pickFirstAvailableDay(guest);
  await (await firstSlotButton(guest)).click();
  await guest.getByLabel("Your name").fill(request ? "Rhea Request" : "Bob Booker");
  await guest.getByLabel("Email").fill(uniqueEmail("viewtabs"));
  await guest.getByRole("button", { name: request ? "Request booking" : "Confirm booking" }).click();
  await expect(guest.getByRole("heading", { name: /You are scheduled|Waiting for the host/ })).toBeVisible();
  await context.close();
}

/**
 * One host for every case: two event types (one needs confirmation), a booking of each (so Upcoming counts 2 and
 * Unconfirmed 1), a team with an event type (so the team filter and the event types owner filter show), and a
 * routing form with one question.
 */
test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const email = await signUpVerified(page, "Vera Views", "viewtabs");
  const username = `vera${stamp}`;
  await configureProfile(page, username, "Europe/Istanbul");
  await createEventType(page, "Intro call", { minNotice: "0" });
  await createEventType(page, "Review", { minNotice: "0" });
  await page.getByRole("link", { name: "Review", exact: true }).click();
  await expect(page.locator("[data-shell=top-bar]")).toContainText("Review");
  await page.getByRole("navigation", { name: "Event type settings" }).getByRole("link", { name: "Privacy & security" }).click();
  await page.getByLabel("Requires confirmation").check();
  await page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Event type saved.")).toBeVisible();
  await guestBooks(browser, `/${username}/intro-call`);
  await guestBooks(browser, `/${username}/review`, true);

  // A team the host is in, with one event type. Only an admin makes teams; the admin joins with "Add me".
  await execSql(`UPDATE "user" SET role = 'admin' WHERE email = $1`, [email]);
  const teamId = randomUUID();
  await execSql("INSERT INTO team (id, name, slug) VALUES ($1, $2, $3)", [teamId, TEAM, `crew-${stamp}`]);
  await page.goto(`/teams/${teamId}`);
  await page.getByRole("button", { name: "Add me" }).click();
  await expect(page.getByRole("button", { name: "Add me" })).toHaveCount(0);
  await page.goto(`/teams/${teamId}/event-types/new?type=collective`);
  await page.getByLabel("Title").fill("Team sync");
  await page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" }).click();
  await expect(page.locator("[data-shell=top-bar]")).toContainText("Team sync");

  await page.goto("/routing-forms/new");
  await page.getByLabel("Name", { exact: true }).fill("Qualify");
  await pickOption(page, page.locator("#newFieldType"), "Text");
  await page.getByRole("button", { name: "Add question" }).click();
  await page.locator("#f-label-0").fill("Company");
  await page.locator("#f-key-0").fill("company");
  await page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/routing-forms\/(?!new$)[^/]+$/);
  formPath = new URL(page.url()).pathname;

  cookies = await context.cookies();
  await context.close();
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(cookies);
});

/** The menu: the side panel when it shows, else the drawer behind the hamburger (opened here). */
async function openMenu(page: Page): Promise<Locator> {
  const hamburger = page.getByRole("button", { name: "Open menu" });
  if (await hamburger.isVisible()) {
    await hamburger.click();
    return page.getByRole("dialog", { name: "Menu" });
  }
  return page.locator("[data-shell=panel]").first();
}

/** Every link in a tab bar has its 16 px icon before the word. */
async function expectTabIcons(tabs: Locator, count: number) {
  await expect(tabs.getByRole("link")).toHaveCount(count);
  for (const link of await tabs.getByRole("link").all()) {
    const icon = link.locator("span[aria-hidden] svg");
    await expect(icon).toHaveCount(1);
    const box = (await icon.boundingBox())!;
    expect([box.width, box.height]).toEqual([16, 16]);
  }
}

/** Filter is its icon and word, the icon alone on a phone (the word stays for screen readers). */
async function expectFilterLooks(filter: Locator, phone: boolean) {
  await expect(filter).toBeVisible();
  const word = filter.getByText("Filter", { exact: true });
  const { width } = (await filter.boundingBox())!;
  const wordWidth = (await word.boundingBox())?.width ?? 0;
  if (phone) {
    expect(width).toBeLessThanOrEqual(32);
    expect(wordWidth).toBeLessThanOrEqual(1);
  } else {
    expect(wordWidth).toBeGreaterThan(20);
  }
}

for (const width of [390, 768, 1440]) {
  const phone = width < 600;

  test.describe(`at ${width} px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
    });

    test("Bookings is one menu item; its tabs carry the counts and live in the address", async ({ page }) => {
      await page.goto("/bookings");
      const row = page.locator("[data-shell=view-row]");
      const tabs = row.getByRole("navigation", { name: "Bookings" });
      await expect(tabs.getByRole("link")).toHaveText([/^Upcoming\s*2$/, /^Unconfirmed\s*1$/, /^Past$/, /^Cancelled$/]);
      await expect(tabs.getByRole("link", { name: /^Upcoming/ })).toHaveAttribute("aria-current", "page");
      await expectTabIcons(tabs, 4);
      // The top bar names Bookings on every tab.
      const heading = page.locator("[data-shell=top-bar]").getByRole("heading", { name: "Bookings", level: 1 });
      await expect(heading).toBeVisible();

      // The menu: one Bookings item, no children, its count what needs you (the one to confirm).
      const menu = await openMenu(page);
      await expect(menu.locator("[aria-current=page]")).toHaveText(/^Bookings\s*1 to confirm$/);
      for (const name of ["Upcoming", "Unconfirmed", "Past", "Cancelled"]) {
        await expect(menu.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveCount(0);
      }
      if (await page.getByRole("dialog", { name: "Menu" }).isVisible()) {
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
      }

      // The picked tab is in the address, and survives a reload and the back button.
      const current = tabs.locator("[aria-current=page]");
      await tabs.getByRole("link", { name: /^Unconfirmed/ }).click();
      await expect(page).toHaveURL(/\/bookings\?tab=unconfirmed$/);
      await expect(current).toHaveText(/^Unconfirmed/);
      await expect(heading).toBeVisible();
      await page.reload();
      await expect(current).toHaveText(/^Unconfirmed/);
      await expect(page.getByText("Rhea Request").first()).toBeVisible();
      await tabs.getByRole("link", { name: /^Past/ }).click();
      await expect(page).toHaveURL(/\/bookings\?tab=past$/);
      await expect(current).toHaveText(/^Past/);
      await page.goBack();
      await expect(page).toHaveURL(/\/bookings\?tab=unconfirmed$/);
      await expect(current).toHaveText(/^Unconfirmed/);
      await page.goBack();
      await expect(page).toHaveURL(/\/bookings$/);
      await expect(current).toHaveText(/^Upcoming/);
    });

    test("Filter opens the three filters; each value set is a chip, its X clears it, Reset clears all", async ({ page }) => {
      await page.goto("/bookings");
      const row = page.locator("[data-shell=view-row]");
      const chips = page.locator("[data-shell=view-chips]");
      const filter = row.getByRole("button", { name: /^Filter/ });
      await expect(chips).toHaveCount(0);
      await expect(filter).toHaveAccessibleName("Filter");
      await expectFilterLooks(filter, phone);

      await filter.click();
      const popover = page.locator("[data-slot=popover-content]");
      await expect(popover.getByRole("combobox", { name: "Event type" })).toBeVisible();
      await expect(popover.getByRole("combobox", { name: "Team" })).toBeVisible();
      await expect(popover.getByRole("button", { name: /^Date/ })).toHaveText("Any");
      await popover.getByRole("combobox", { name: "Event type" }).click();
      await page.getByRole("option", { name: "Intro call" }).click();
      await expect(page).toHaveURL(/tab=upcoming&eventType=/);
      await expect(chips.locator("[data-shell=view-chip]")).toHaveText(["Event type: Intro call"]);
      await expect(row.getByRole("button", { name: "Filter, 1 applied" })).toBeVisible();
      await expect(page.getByText("Bob Booker").first()).toBeVisible();
      await expect(page.getByText("Rhea Request")).toHaveCount(0);

      // The chip's X clears its filter.
      await chips.getByRole("link", { name: "Clear Event type" }).click();
      await expect(page).toHaveURL(/\/bookings\?tab=upcoming$/);
      await expect(chips).toHaveCount(0);

      // A team the admin runs lists every host's bookings of it (the chip says so), and offers the team's event types.
      const teamChip = new RegExp(`^Team: ${TEAM}(, all hosts)?$`);
      await filter.click();
      await pickOption(page, popover.getByRole("combobox", { name: "Team" }), TEAM);
      await expect(page).toHaveURL(/tab=upcoming&team=/);
      await expect(chips.locator("[data-shell=view-chip]")).toHaveText([teamChip]);
      await filter.click();
      await pickOption(page, popover.getByRole("combobox", { name: "Event type" }), "Team sync");
      await expect(page).toHaveURL(/&eventType=/);
      await expect(chips.locator("[data-shell=view-chip]")).toHaveText(["Event type: Team sync", teamChip]);

      await filter.click();
      await popover.getByRole("button", { name: /^Date/ }).click();
      await popover.locator("td[data-day] button:not([disabled])").first().click();
      await popover.getByRole("button", { name: "Apply" }).click();
      await expect(page).toHaveURL(/&from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/);
      await expect(chips.locator("[data-shell=view-chip]")).toHaveText(["Event type: Team sync", teamChip, /^Date: \S/]);
      await expect(row.getByRole("button", { name: "Filter, 3 applied" })).toBeVisible();

      // One chip's X clears that filter only.
      await chips.getByRole("link", { name: "Clear Date" }).click();
      await expect(page).toHaveURL((url) => !url.searchParams.has("from") && url.searchParams.has("team") && url.searchParams.has("eventType"));
      await expect(chips.locator("[data-shell=view-chip]")).toHaveText(["Event type: Team sync", teamChip]);
      await expect(row.getByRole("button", { name: "Filter, 2 applied" })).toBeVisible();

      // Reset clears the rest and keeps the tab.
      await chips.getByRole("link", { name: "Reset", exact: true }).click();
      await expect(page).toHaveURL(/\/bookings\?tab=upcoming$/);
      await expect(chips).toHaveCount(0);
      await expect(filter).toHaveAccessibleName("Filter");
    });

    test("\"Times in\" is the list's first line, not in the row", async ({ page }) => {
      await page.goto("/bookings");
      const row = page.locator("[data-shell=view-row]");
      const timesIn = page.getByTestId("times-in");
      await expect(timesIn).toHaveText(/^Times in .*Istanbul/);
      await expect(row).not.toContainText("Times in");
      expect(await timesIn.evaluate((el) => el.previousElementSibling === null)).toBe(true);
      const firstDay = page.locator("main section h2").first();
      expect((await timesIn.boundingBox())!.y).toBeLessThan((await firstDay.boundingBox())!.y);
    });

    test("the tabs scroll on a phone while Filter stays pinned at the end", async ({ page }) => {
      await page.goto("/bookings");
      const row = page.locator("[data-shell=view-row]");
      const start = row.locator("[data-shell=view-row-start]");
      const filter = row.getByRole("button", { name: /^Filter/ });
      const cancelled = row.getByRole("link", { name: /^Cancelled/ });
      const before = (await filter.boundingBox())!;
      const rowBox = (await row.boundingBox())!;
      // Filter sits at the row's end, inside the page.
      expect(before.x + before.width).toBeLessThanOrEqual(width);
      expect(before.x + before.width).toBeGreaterThan(rowBox.x + rowBox.width - 24);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (!phone) {
        await expect(cancelled).toBeInViewport({ ratio: 1 });
        await expect(row.getByRole("button", { name: /More$/ })).toHaveCount(0);
        return;
      }
      expect(before.width).toBeLessThanOrEqual(32);
      const overflow = await start.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeGreaterThan(0);
      await expect(row.getByRole("button", { name: /More$/ })).toHaveCount(0); // no fold on a phone
      await start.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
      await expect.poll(() => start.evaluate((el) => el.scrollLeft)).toBe(overflow);
      await expect(cancelled).toBeInViewport({ ratio: 1 });
      expect(await filter.boundingBox()).toEqual(before);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });

    test("event types: the status tabs show their icons; the owner filter is Filter with a chip", async ({ page }) => {
      await page.goto("/event-types");
      const row = page.locator("[data-shell=view-row]");
      const tabs = row.getByRole("navigation", { name: "Event type status" });
      await expect(tabs.getByRole("link")).toHaveText([/^All\s*\d+$/, /^Active/, /^Hidden/, /^Off/]);
      await expectTabIcons(tabs, 4);
      const chips = page.locator("[data-shell=view-chips]");
      await expect(chips).toHaveCount(0);
      const filter = row.getByRole("button", { name: /^Filter/ });
      await expect(filter).toHaveAccessibleName("Filter");
      await expectFilterLooks(filter, phone);
      await filter.click();
      await page.getByRole("menuitem", { name: TEAM }).click();
      await expect(page).toHaveURL(/owner=/);
      await expect(chips.locator("[data-shell=view-chip]")).toHaveText([`Owner: ${TEAM}`]);
      await expect(filter).toHaveAccessibleName("Filter, 1 applied");
      await expect(page.getByRole("link", { name: "Team sync" }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: "Intro call", exact: true })).toHaveCount(0);
      await chips.getByRole("link", { name: "Clear Owner" }).click();
      await expect(page).toHaveURL(/\/event-types$/);
      await expect(chips).toHaveCount(0);
    });

    test("a routing form's tabs show their icons", async ({ page }) => {
      await page.goto(formPath);
      const tabs = page.locator("[data-shell=view-row]").getByRole("navigation", { name: "Routing form" });
      await expect(tabs.getByRole("link")).toHaveText([/^Questions\s*1$/, /^Rules$/, /^Responses$/, /^Share$/]);
      await expect(tabs.getByRole("link", { name: /^Questions/ })).toHaveAttribute("aria-current", "page");
      await expectTabIcons(tabs, 4);
    });
  });
}
