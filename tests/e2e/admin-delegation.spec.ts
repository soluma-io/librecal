import { expect, test } from "@playwright/test";
import { execSql, guardBrowserErrors, pickOption, sectionAdd, signUpAs } from "./helpers";

/**
 * Settings > Integrations > Calendars (INT-020): an admin adds a delegation in the sheet and
 * sees it listed, opens it again (no key is shown) and removes it. The domain is one nobody on the
 * server has an address in, so provisioning connects no one and no provider is ever called.
 */
test.describe.configure({ mode: "serial" });
guardBrowserErrors();

const DOMAIN = `delegation-${Date.now()}.example`;
const TENANT = "11111111-2222-3333-4444-555555555555";
const CLIENT = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const SECRET = "e2e-client-secret-value";

test.afterAll(async () => {
  await execSql("DELETE FROM delegation_credential WHERE domain = $1", [DOMAIN]);
});

test("a member can't open the Calendars tab", async ({ page }) => {
  await signUpAs(page, "user", "Member Mia", "delegmember");
  // A member's Integrations is their own read-only list: no tabs, no delegations.
  await page.goto("/settings/integrations?tab=calendars");
  await expect(page.locator("[data-shell=top-bar] h1")).toHaveText("Integrations");
  await expect(page.getByRole("heading", { name: "Calendar delegation" })).toHaveCount(0);
});

test("an admin adds a Microsoft 365 delegation, sees it listed, and removes it", async ({ page }) => {
  await signUpAs(page, "admin", "Admin Ida", "delegadmin");
  await page.goto("/settings/integrations?tab=calendars");
  await expect(page.getByRole("heading", { name: "Calendar delegation" })).toBeVisible();

  await sectionAdd(page, "Calendar delegation", "Add delegation").click();
  const sheet = page.locator("[data-shell=sheet]");
  await expect(sheet.getByRole("heading", { name: "Add delegation" })).toBeVisible();
  // The list has no form of its own; the sheet's form must be hydrated before typing.
  await page.waitForFunction(() => {
    const form = document.querySelector("[data-shell=sheet] form");
    return !!form && Object.keys(form).some((key) => key.startsWith("__reactFiber$"));
  });
  await expect(sheet.getByText("Set up in Google Workspace")).toBeVisible();
  await pickOption(page, sheet.getByLabel("Provider"), "Microsoft 365");
  await expect(sheet.getByText("Set up in Microsoft Entra")).toBeVisible();
  await sheet.getByLabel("Domain").fill(DOMAIN);
  await sheet.getByLabel("Directory (tenant) ID").fill(TENANT);
  await sheet.getByLabel("Application (client) ID").fill(CLIENT);
  await sheet.getByLabel("Client secret").fill(SECRET);
  await sheet.getByRole("button", { name: /Add delegation/ }).click();

  const row = page.getByTestId(`delegation-row-${DOMAIN}-microsoft`);
  await expect(row).toBeVisible();
  await expect(row).toContainText("Microsoft 365");
  await expect(row).toContainText(CLIENT);
  await expect(row).toContainText("On");
  await expect(page.locator("[data-shell=sheet]")).toHaveCount(0);

  // A second one for the same provider and domain is refused at the domain.
  await sectionAdd(page, "Calendar delegation", "Add delegation").click();
  await pickOption(page, sheet.getByLabel("Provider"), "Microsoft 365");
  await sheet.getByLabel("Domain").fill(DOMAIN);
  await sheet.getByLabel("Directory (tenant) ID").fill(TENANT);
  await sheet.getByLabel("Application (client) ID").fill(CLIENT);
  await sheet.getByLabel("Client secret").fill(SECRET);
  await sheet.getByRole("button", { name: /Add delegation/ }).click();
  await expect(sheet.getByText("This domain already has a delegation for this provider.")).toBeVisible();

  // Opened again: the client, never the secret.
  await page.goto("/settings/integrations?tab=calendars");
  await row.getByRole("link", { name: `Open ${DOMAIN}` }).click();
  await expect(sheet.getByRole("heading", { name: DOMAIN })).toBeVisible();
  await expect(sheet).toContainText(CLIENT);
  await expect(sheet.getByRole("switch", { name: "On" })).toBeChecked();
  expect(await page.content()).not.toContain(SECRET);

  // Remove, after confirming.
  await sheet.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(`Remove the delegation for ${DOMAIN}?`);
  await page.getByRole("button", { name: "Remove delegation" }).click();
  await expect(row).toHaveCount(0);
});
