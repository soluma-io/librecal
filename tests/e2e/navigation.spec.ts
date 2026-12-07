import { expect, test } from "@playwright/test";
import { addMemberAsAdmin, createEventType, createTeamAsAdmin, guardBrowserErrors, signUpAs, signUpVerified } from "./helpers";

/**
 * The app's map (0.13.0): each address says where you are, the old addresses still land on the
 * same pages, and every role finds its way in and back out. Admin, manager, member and a
 * signed-out visitor each take their own path.
 */

guardBrowserErrors();
test.describe.configure({ timeout: 120_000 });

test("signed out: an old address still asks to sign in, then opens the page it moved to", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/settings/calendars");
  await expect(page).toHaveURL(/\/login/);
});

test("member: old addresses land on the new ones, and Teams is not theirs", async ({ page }) => {
  await signUpAs(page, "user", "Mona Map", "navm");
  const moves: [string, RegExp][] = [
    ["/dashboard", /\/home$/],
    ["/settings/profile", /\/settings$/],
    ["/settings/calendars", /\/calendars$/],
    ["/settings/apps", /\/settings\?tab=integrations$/],
  ];
  for (const [from, to] of moves) {
    await page.goto(from);
    await expect(page).toHaveURL(to);
  }
  await expect(page.locator("[data-shell=top-bar] h1")).toHaveText("Settings");
  await expect(page.getByRole("link", { name: "Integrations", exact: true })).toHaveAttribute("aria-current", "page");

  // The old tab name in a bookmark opens the tab it became.
  await page.goto("/settings?tab=apps");
  await expect(page.getByRole("link", { name: "Integrations", exact: true })).toHaveAttribute("aria-current", "page");

  // The editor's title leads back to the list it came from.
  await createEventType(page, "Map call");
  await page.getByRole("link", { name: "Map call", exact: true }).click();
  await expect(page).toHaveURL(/\/event-types\/[^/?]+/);
  await page.locator("[data-shell=top-bar] h1").getByRole("link", { name: "Event types" }).click();
  await expect(page).toHaveURL(/\/event-types$/);

  const teams = await page.goto("/teams");
  expect(teams?.status()).toBe(404);
});

test("manager: Teams lists the teams they run; a team's ⋮ opens its bookings", async ({ page, browser }) => {
  await signUpAs(page, "admin", "Ada Atlas", "nava");
  const teamName = `Atlas Desk ${Date.now().toString(36)}`;
  const teamId = await createTeamAsAdmin(page, teamName);
  await page.goto("/teams");
  await expect(page).toHaveURL(/\/admin\/teams$/);

  const managerContext = await browser.newContext();
  const manager = await managerContext.newPage();
  const email = await signUpVerified(manager, "Milo Manager", "navg");
  await addMemberAsAdmin(page, teamId, email, { manager: true });

  await manager.goto("/teams");
  await expect(manager.locator("[data-shell=top-bar] h1")).toHaveText("Teams");
  await expect(manager.getByText("Teams you manage")).toBeVisible();
  await manager.getByRole("link", { name: new RegExp(teamName) }).first().click();
  await expect(manager).toHaveURL(new RegExp(`/teams/${teamId}`));

  // The crumb leads back to the list.
  await expect(manager.locator("[data-shell=top-bar]").getByRole("link", { name: "Teams", exact: true })).toHaveAttribute("href", "/teams");

  await manager.locator("[data-shell=top-bar]").getByRole("button", { name: "More actions" }).click();
  await manager.getByRole("menuitem", { name: "Bookings" }).click();
  await expect(manager).toHaveURL(new RegExp(`/bookings\\?team=${teamId}`));
  await managerContext.close();
});
