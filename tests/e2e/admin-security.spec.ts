import { expect, test } from "@playwright/test";
import { expectAccessible, guardBrowserErrors, pickOption, signUpAs } from "./helpers";

/**
 * Settings > Audit log (ADM-010): an admin finds their own sign-in and filters the log by action; a
 * member never reaches the page, and the old Administration > Security address leads here.
 */
guardBrowserErrors();

test("an admin sees their own sign-in in the audit log and filters it by action", async ({ page }) => {
  const email = await signUpAs(page, "admin", "Audit Ada", "audit-admin");
  await page.goto("/settings");
  await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Audit log" }).click();
  await expect(page).toHaveURL(/\/settings\/audit-log$/);
  const bar = page.locator("[data-shell=top-bar]");
  await expect(bar.locator("h1")).toHaveText("Audit log");
  await expect(bar.getByRole("navigation", { name: "Path" })).toHaveText(/^Settings/);

  const log = page.getByRole("table", { name: "Audit log" });
  const mine = log.getByRole("row").filter({ hasText: email });
  // The sign-in after the email check, recorded with the person who signed in.
  await expect(mine.filter({ hasText: "Signed in" }).first()).toBeVisible();
  await expectAccessible(page);

  await pickOption(page, page.getByRole("combobox", { name: "Action" }), "Signed in");
  await expect(page).toHaveURL(/action=auth\.sign_in(&|$)/);
  const rows = log.getByRole("row");
  await expect(rows.filter({ hasText: email }).first()).toBeVisible();
  // Only sign-ins are left (the first row is the header).
  const actions = await log.locator("[role=row] [role=cell]:nth-child(2)").allTextContents();
  expect(actions.length).toBeGreaterThan(0);
  expect(new Set(actions)).toEqual(new Set(["Signed in"]));

  // A group with nothing in it yet for this filter: the empty state.
  await pickOption(page, page.getByRole("combobox", { name: "Action" }), "All delegation events");
  await expect(page).toHaveURL(/action=delegation\.\*/);
  // Other specs on this server may have recorded delegation events; this admin has none.
  await page.goto(`/settings/audit-log?action=delegation.*&q=${encodeURIComponent(email)}`);
  await expect(page.getByText("No events match these filters.")).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/settings\/audit-log$/);

  // The address it had before it moved into Settings.
  await page.goto("/admin/security");
  await expect(page).toHaveURL(/\/settings\/audit-log$/);
});

test("members can't open Settings > Audit log", async ({ page }) => {
  await signUpAs(page, "user", "Member Max", "audit-member");
  await page.goto("/settings");
  await expect(page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Audit log" })).toHaveCount(0);
  await page.goto("/settings/audit-log");
  await expect(page).toHaveURL(/\/home$/);
  const res = await page.request.get("/api/admin/audit-log");
  expect(res.status()).toBe(403);
});
