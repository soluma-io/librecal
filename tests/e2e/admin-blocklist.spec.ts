import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  configureProfile,
  createEventType,
  execSql,
  expectAccessible,
  firstSlotButton,
  guardBrowserErrors,
  pickFirstAvailableDay,
  signUpAs,
  waitForHydration,
} from "./helpers";
import { uniqueEmail } from "./mailpit";

/**
 * The server's blocklist (ADM-015): an admin adds a domain in Settings > Access, section
 * Blocklist; a booker with an address on it is refused on a public booking page without being told
 * why, and a booker from another domain books as usual. The domain is unique to this run, so other
 * specs are never affected; the entry is removed at the end (afterAll as a backstop).
 */
test.describe.configure({ mode: "serial" });
guardBrowserErrors();

const DOMAIN = `blocked-${Date.now().toString(36)}.test`;
let admin: Page;
let username: string;

test.afterAll(async () => {
  await execSql("DELETE FROM blocklist_entry WHERE value = $1", [DOMAIN]);
});

/** Books the first free slot as `email`; returns the page, on the confirmation or showing the refusal. */
async function book(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/${username}/blocklist-check`);
  await pickFirstAvailableDay(page);
  await (await firstSlotButton(page)).click();
  await page.getByLabel("Your name").fill("Bea Booker");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Confirm booking" }).click();
  return page;
}

test("an admin adds a domain to the blocklist from Settings > Access", async ({ browser }) => {
  admin = await (await browser.newContext()).newPage();
  await signUpAs(admin, "admin", "Ada Admin", "blocklist-admin");
  username = `ada${Date.now().toString(36)}`;
  await configureProfile(admin, username, "UTC");
  await createEventType(admin, "Blocklist check", { minNotice: "0" });

  await admin.goto("/settings/access");
  await expect(admin.getByRole("heading", { name: "Blocklist" })).toBeVisible();
  await admin.getByRole("link", { name: "Add", exact: true }).click();
  const sheet = admin.locator("[data-shell=sheet]");
  await expect(sheet.getByRole("heading", { name: "Add to the blocklist" })).toBeVisible();
  await waitForHydration(admin);
  await expect(sheet.getByRole("radio", { name: "Domains" })).toBeChecked();
  await sheet.getByLabel("Domains to block").fill(`@${DOMAIN.toUpperCase()}\nnot a domain`);
  await sheet.getByRole("button", { name: /^Save/ }).click();
  await expect(sheet.getByText("Not a valid domain: not, a, domain")).toBeVisible();

  await sheet.getByLabel("Domains to block").fill(`@${DOMAIN.toUpperCase()}`);
  await sheet.getByLabel("Reason (optional)").fill("Spam wave");
  await sheet.getByRole("button", { name: /^Save/ }).click();
  await expect(sheet).toHaveCount(0);
  const row = admin.getByTestId(`blocklist-row-${DOMAIN}`);
  await expect(row).toContainText("Spam wave");
  await expect(row).toContainText("Ada Admin");
  await expectAccessible(admin);

  // Search narrows the list and stays on the page.
  await admin.getByLabel("Search the blocklist").fill("spam wave");
  await admin.keyboard.press("Enter");
  await expect(admin).toHaveURL(/\/settings\/access\?bq=spam/);
  await expect(admin.getByTestId(`blocklist-row-${DOMAIN}`)).toBeVisible();
});

test("a booker on the blocked domain is refused; another domain books", async ({ browser }) => {
  const refused = await book(browser, `bea@mail.${DOMAIN}`);
  await expect(refused.getByText("This email address can't be used to book here.")).toBeVisible();
  await expect(refused).not.toHaveURL(/\/booking\//);
  await expect(refused.getByText(/blocklist/i)).toHaveCount(0);

  const booked = await book(browser, uniqueEmail("blocklist-ok"));
  await expect(booked).toHaveURL(/\/booking\/[A-Za-z0-9_-]+\?token=.+&new=1/);
  await expect(booked.getByRole("heading", { name: "You are scheduled" })).toBeVisible();
});

test("the admin removes the entry after confirming", async () => {
  // The old address leads to the section's new home.
  await admin.goto("/admin/security?tab=blocklist");
  await expect(admin).toHaveURL(/\/settings\/access/);
  await admin.getByRole("button", { name: `Remove ${DOMAIN}` }).click();
  const dialog = admin.getByRole("alertdialog");
  await expect(dialog).toContainText(`Remove ${DOMAIN} from the blocklist?`);
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(admin.getByTestId(`blocklist-row-${DOMAIN}`)).toHaveCount(0);
});
