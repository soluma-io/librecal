import { type Browser, expect, type Page, test } from "@playwright/test";
import { guardBrowserErrors, pickOption, queryValue, signUpAs, waitForHydration } from "./helpers";

/**
 * Impersonation (ADM-016, ADR-0022): a member opts in under Settings > Security, an admin signs in
 * as them from the member's page (view only), sees the banner, a change is refused, and Stop
 * returns the admin to their own session. Runs in order.
 */
test.describe.configure({ mode: "serial" });
guardBrowserErrors();

let admin: Page;
let member: Page;
let memberEmail: string;
let memberId: string;
const MEMBER = `Member Mo ${Date.now() % 100000}`;

async function freshPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

const consentOf = () => queryValue<string>(`SELECT impersonation_consent FROM "user" WHERE id = $1`, [memberId]);

test("a member lets admins view their account", async ({ browser }) => {
  member = await freshPage(browser);
  memberEmail = await signUpAs(member, "user", MEMBER, "imp-member");
  memberId = (await queryValue<string>(`SELECT id FROM "user" WHERE email = $1`, [memberEmail])) ?? "";
  await member.goto("/settings/security");
  await expect(member.getByRole("heading", { name: "Let admins sign in as you to help" })).toBeVisible();
  await expect(member.getByText("No administrator has signed in as you.")).toBeVisible();
  await pickOption(member, member.getByRole("combobox", { name: "Admin access" }), "View only");
  await expect.poll(consentOf).toBe("read");
});

test("an admin signs in as the member, view only, and sees the banner", async ({ browser }) => {
  admin = await freshPage(browser);
  await signUpAs(admin, "admin", "Admin Ada", "imp-admin");
  await admin.goto(`/settings/users/${memberId}`);
  await waitForHydration(admin);
  await admin.locator("[data-shell=top-bar]").getByRole("button", { name: "More actions" }).click();
  await admin.getByRole("menuitem", { name: `Sign in as ${MEMBER}` }).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: "View only" })).toBeChecked();
  // The member allowed viewing only: no choice to allow changes.
  await expect(dialog.getByRole("radio", { name: "Allow changes" })).toHaveCount(0);
  await dialog.getByLabel("Reason").fill("Checking why bookings fail");
  await dialog.getByRole("button", { name: `Sign in as ${MEMBER}` }).click();
  await expect(admin).toHaveURL(/\/home$/);
  await expect(admin.getByText(new RegExp(`You’re signed in as ${MEMBER} \\(View only\\)\\. Ends at`))).toBeVisible();
});

test("a change is refused while viewing only", async () => {
  await admin.goto("/settings");
  await waitForHydration(admin);
  const name = admin.getByLabel("Name", { exact: true });
  await name.fill("Changed by admin");
  await expect(admin).toHaveURL(/impersonation=read-only/);
  await expect(admin.getByRole("alert").filter({ hasText: `You’re viewing as ${MEMBER}; changes are off.` })).toBeVisible();
  expect(await queryValue<string>(`SELECT name FROM "user" WHERE id = $1`, [memberId])).toBe(MEMBER);
  // Account security is off limits too: the consent can't be changed from here. (In-app navigation:
  // the refused name is still unsaved, so a full page load would ask to leave.)
  await admin.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Security" }).click();
  await expect(admin).toHaveURL(/\/settings\/security$/);
  await pickOption(admin, admin.getByRole("combobox", { name: "Admin access" }), "View and make changes");
  await expect(admin).toHaveURL(/impersonation=account/);
  expect(await consentOf()).toBe("read");
});

test("Stop returns the admin to their own session, and the member sees who signed in", async () => {
  await admin.getByRole("button", { name: "Stop" }).click();
  await expect(admin).toHaveURL(new RegExp(`/settings/users/${memberId}$`));
  await expect(admin.getByText(/You’re signed in as/)).toHaveCount(0);
  await expect(admin.locator("[data-shell=top-bar] h1")).toHaveText(MEMBER);
  await member.goto("/settings/security");
  await expect(member.getByText(/Admin Ada .*view only/)).toBeVisible();
  await expect(member.getByText("Reason: Checking why bookings fail")).toBeVisible();
});
