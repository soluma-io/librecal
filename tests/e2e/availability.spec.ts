import { expect, type Page, test } from "@playwright/test";
import { configureProfile, createEventType, expectAccessible, expectTopBar, guardBrowserErrors, signUpVerified, waitForHydration } from "./helpers";

guardBrowserErrors();

/** From the Availability list into the default schedule's page. */
async function openWorkingHours(page: Page) {
  await page.goto("/availability");
  await page
    .locator("[data-shell=main]")
    .getByRole("link", { name: /^Working hours/ })
    .click();
  await expect(page).toHaveURL(/\/availability\/[^/?]+$/);
  await waitForHydration(page);
}

test("the list: one row per schedule, + Schedule and the troubleshooter in the top bar", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Lia List", "avlist");
  await page.goto("/availability");

  const bar = page.locator("[data-shell=top-bar]");
  await expect(bar.getByRole("heading", { name: "Availability", level: 1 })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Schedule", exact: true })).toBeVisible();
  await bar.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Troubleshooter" })).toHaveAttribute(
    "href",
    "/availability/troubleshoot",
  );
  await page.keyboard.press("Escape");

  const list = page.getByRole("list", { name: "Schedules" });
  const row = list.getByRole("link", { name: /^Working hours/ });
  await expect(row).toContainText("Default");
  await expect(row).toContainText("Mon – Fri · 09:00 – 17:00");
  await expectAccessible(page);
});

test("a schedule's page: path, ⋮, name and time zone, a row per day, Save in the footer", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Ava Availability", "avail");
  await openWorkingHours(page);

  const bar = page.locator("[data-shell=top-bar]");
  await expectTopBar(page, "Availability", ["Working hours"]);
  await expect(bar.locator("h1").getByRole("link", { name: "Availability" })).toHaveAttribute("href", "/availability");
  await expect(bar.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(bar.getByRole("link", { name: /New schedule|Schedule/ })).toHaveCount(0);
  await bar.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Make default" })).toBeDisabled();
  await expect(page.getByRole("menuitem", { name: "Troubleshooter" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete" })).toBeDisabled();
  await page.keyboard.press("Escape");

  const main = page.locator("[data-shell=main]");
  await expect(main.getByText("Default schedule · Used by 0 event types")).toBeVisible();
  await expect(main.getByLabel("Name")).toHaveValue("Working hours");
  await expect(main.getByLabel("Time zone")).toBeVisible();
  await expect(main.getByText("40 hours a week")).toBeVisible();
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]) {
    await expect(main.getByRole("switch", { name: `${day} available` })).toBeVisible();
  }
  await expect(main.getByRole("combobox", { name: "Monday range 1 start" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Monday range 1 end" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Remove Monday range 1" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Add a range to Monday" })).toBeVisible();
  await expect(main.getByTestId("day-row").filter({ hasText: "Sunday" })).toContainText("Unavailable");
  await expect(main.getByText("Date overrides", { exact: true })).toBeVisible();
  // "+ Add an override" sits at the end of the section's heading line, like every section's add button.
  await expect(
    main.locator("[data-section-head]", { has: page.getByRole("heading", { name: "Date overrides" }) }).getByRole("button", { name: "Add an override" }),
  ).toBeVisible();
  await expect(main.getByText("Week at a glance")).toHaveCount(0);

  await main.getByRole("button", { name: "Copy Monday’s hours to other days" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Copy Monday’s hours to" })).toBeVisible();
  await page.keyboard.press("Escape");

  const footer = page.locator("[data-shell=save-footer]");
  await expect(footer.getByRole("button", { name: "Save" })).toBeVisible();
  await expectAccessible(page);
});

test("editing the hours: add and remove a range, turn a day on, discard, save", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Eddie Edit", "avedit");
  await openWorkingHours(page);
  const main = page.locator("[data-shell=main]");
  const footer = page.locator("[data-shell=save-footer]");

  await main.getByRole("button", { name: "Add a range to Monday" }).click();
  await expect(main.getByRole("combobox", { name: "Monday range 2 start" })).toHaveText("17:00");
  await expect(footer).toContainText("Unsaved changes");
  await footer.getByRole("button", { name: "Discard" }).click();
  await expect(main.getByRole("combobox", { name: "Monday range 2 start" })).toHaveCount(0);
  await expect(footer).not.toContainText("Unsaved changes");

  await main.getByRole("switch", { name: "Saturday available" }).click();
  await expect(main.getByRole("combobox", { name: "Saturday range 1 start" })).toHaveText("09:00");
  await main.getByRole("button", { name: "Remove Friday range 1" }).click();
  await expect(main.getByTestId("day-row").filter({ hasText: "Friday" })).toContainText("Unavailable");
  await footer.getByRole("button", { name: "Save" }).click();
  await expect(footer.getByText("Schedule saved.")).toBeVisible();
  await page.reload();
  await expect(main.getByRole("switch", { name: "Saturday available" })).toBeChecked();
  await expect(main.getByRole("switch", { name: "Friday available" })).not.toBeChecked();
});

test("on a phone the time zone and the day rows fit the width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUpVerified(page, "Pia Phone", "avphone");
  await openWorkingHours(page);
  const main = page.locator("[data-shell=main]");
  await expect(main.getByLabel("Time zone")).toBeInViewport();
  const copy = main.getByRole("button", { name: "Copy Monday’s hours to other days" });
  await copy.scrollIntoViewIfNeeded();
  const box = (await copy.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.locator("[data-shell=save-footer]").getByRole("button", { name: "Save" })).toBeVisible();
});

test("a new schedule is made in the side panel; Make default moves the marker", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Ned Newschedule", "avnew");
  await page.goto("/availability");
  await page.locator("[data-shell=top-bar]").getByRole("link", { name: "Schedule", exact: true }).click();
  const sheet = page.locator("[data-shell=sheet]");
  await expect(sheet.getByRole("heading", { name: "New schedule" })).toBeVisible();
  await expect(sheet.getByLabel("Name")).toBeVisible();
  await expect(sheet.getByLabel("Time zone")).toBeVisible();
  await sheet.getByLabel("Name").fill("Support hours");
  await sheet.getByRole("button", { name: "Save" }).click();
  const bar = page.locator("[data-shell=top-bar]");
  await expectTopBar(page, "Availability", ["Support hours"]);
  await expect(page).toHaveURL(/\/availability\/[^/?]+$/);

  await bar.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Make default" }).click();
  await expect(page.locator("[data-shell=main]").getByText(/^Default schedule/)).toBeVisible();

  await bar.getByRole("link", { name: "Availability" }).click();
  const list = page.getByRole("list", { name: "Schedules" });
  await expect(list.getByRole("link")).toHaveCount(2);
  await expect(list.getByRole("link", { name: /^Support hours/ })).toContainText("Default");
  await expect(list.getByRole("link", { name: /^Working hours/ })).not.toContainText("Default");
});

test("an old address for the new-schedule sheet beside a schedule opens it on the list", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Olly Oldlink", "avold");
  await openWorkingHours(page);
  await page.goto(`${page.url()}?sheet=new`);
  await expect(page).toHaveURL(/\/availability\?sheet=new$/);
  await expect(page.locator("[data-shell=sheet]").getByRole("heading", { name: "New schedule" })).toBeVisible();
});

test("the troubleshooter: under Availability, inputs in a filter row, a table of Time, Status and Because of", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUpVerified(page, "Tess Trouble", "avtroub");
  await configureProfile(page, `tess${Date.now().toString(36)}`, "Europe/Istanbul");
  await createEventType(page, "Intro call", { minNotice: "0" });
  await page.goto("/availability/troubleshoot");
  const bar = page.locator("[data-shell=top-bar]");
  await expectTopBar(page, "Availability", ["Troubleshooter"]);
  await expect(bar.locator("h1").getByRole("link", { name: "Availability" })).toHaveAttribute("href", "/availability");
  await expect(bar.getByRole("link", { name: /New schedule/ })).toHaveCount(0);
  const row = page.getByRole("group", { name: "Event type, host and date" });
  await expect(row).toHaveAttribute("data-filter-row");
  await expect(row).toContainText("Event type");
  await expect(row).toContainText("Host");
  await expect(row).toContainText("Date");
  await expect(page.getByRole("columnheader", { name: "Time" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Status" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Because of" })).toBeVisible();
  await expectAccessible(page);
  // On a phone the reason folds under the status, and the filters take the whole width.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("columnheader", { name: "Because of" })).toBeHidden();
  await expect(page.locator("[data-troubleshoot-slot] td span.block").first()).toBeVisible();
  const widths = await row.locator("[data-chip]").evaluateAll((chips) => chips.map((c) => Math.round(c.getBoundingClientRect().width)));
  expect(new Set(widths).size, `chips: ${widths}`).toBe(1);
});
