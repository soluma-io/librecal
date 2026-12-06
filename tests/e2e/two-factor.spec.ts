import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expect, type Page, test } from "@playwright/test";
import { execSql, expectAccessible, guardBrowserErrors, PASSWORD, signUpVerified } from "./helpers";

/**
 * Two-factor sign-in with an authenticator app (AUTH-008): set up in Settings, Security (password,
 * QR code or key, a first code, backup codes once), then sign out and sign in again with a code.
 * The test is the authenticator: it computes each TOTP from the key the page shows. Last, an
 * instance that requires two-factor sends a member to setup and back to the page they opened.
 */
guardBrowserErrors();

// Each server process caches the instance settings this long (INSTANCE_SETTINGS_TTL_MS), and a
// change written straight to the database waits it out.
const SETTINGS_TTL_MS = 15_000;

const totp = (key: string) => createOTP(base32.decode(key.replaceAll(" ", ""))).totp();

/** A code other than `used`: a code is accepted once, so wait for the next 30-second window if needed. */
async function freshCode(key: string, used: string): Promise<string> {
  for (let i = 0; i < 35; i++) {
    const code = await totp(key);
    if (code !== used) return code;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("No new code within a TOTP window");
}

/** Clicks "Set up two-factor" once the page is hydrated (a click before that is lost) and gives the password. */
async function startSetup(page: Page) {
  await expect(async () => {
    await page.getByRole("button", { name: "Set up two-factor" }).click({ timeout: 1000 });
    await expect(page.getByLabel("Password")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
}

/** Scans (reads the key), confirms with a code and expects the ten backup codes; returns the key. */
async function turnOn(page: Page): Promise<string> {
  await expect(page.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
  const key = (await page.getByTestId("totp-key").innerText()).trim();
  expect(key).toMatch(/^[A-Z2-7 ]+$/);
  await page.getByLabel("6-digit code from the app").fill(await totp(key));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByRole("heading", { name: "Save your backup codes" })).toBeVisible();
  await expect(page.getByTestId("backup-codes").getByRole("listitem")).toHaveCount(10);
  return key;
}

async function signOut(page: Page) {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Account menu" }).first().click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
}

test("a member turns two-factor on, signs out, and signs in again with a code", async ({ page }) => {
  test.setTimeout(120_000);
  const email = await signUpVerified(page, "Tess Twofactor", "two-factor");

  await page.goto("/settings/profile?tab=security");
  await expect(page.getByRole("heading", { name: "Two-factor sign-in" })).toBeVisible();
  await startSetup(page);
  // Checked once the QR code is up: while Continue is pending its button is dimmed on purpose.
  await expect(page.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
  await expectAccessible(page);
  const key = await turnOn(page);
  const first = await totp(key);
  await page.getByRole("button", { name: "I've saved them" }).click();
  await expect(page.getByRole("button", { name: "Turn off two-factor" })).toBeVisible();

  await signOut(page);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  // The password was right; the code comes next, and the dashboard after it.
  await expect(page).toHaveURL(/\/two-factor\?next=/);
  await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("Code", { exact: true }).fill(await freshCode(key, first));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("the account menu's Help opens the user guide", async ({ page }) => {
  await signUpVerified(page, "Hal Help", "help");
  await page.getByRole("button", { name: "Account menu" }).first().click();
  const help = page.getByRole("menuitem", { name: "Help" });
  await expect(help).toHaveAttribute("href", /^https:\/\/github\.com\/soluma-io\/librecal\/blob\/(v\d+\.\d+\.\d+|main)\/docs\/06-user-guide\/README\.md$/);
  await expect(help).toHaveAttribute("target", "_blank");
});

test.describe("when the instance requires two-factor", () => {
  test.afterAll(async () => {
    await execSql("UPDATE instance_settings SET require_two_factor = false");
    await new Promise((resolve) => setTimeout(resolve, SETTINGS_TTL_MS + 500));
  });

  test("a member is sent to setup, sees their backup codes, then goes on to the page they opened", async ({ page }) => {
    test.setTimeout(120_000);
    await signUpVerified(page, "Rita Required", "required");
    await execSql("INSERT INTO instance_settings (id, require_two_factor) VALUES (1, true) ON CONFLICT (id) DO UPDATE SET require_two_factor = true");
    await expect(async () => {
      await page.goto("/bookings");
      await expect(page).toHaveURL(/\/two-factor\/setup\?next=%2Fbookings$/, { timeout: 1000 });
    }).toPass({ timeout: SETTINGS_TTL_MS + 10_000 });
    await expect(page.getByRole("heading", { name: "Set up two-factor sign-in" })).toBeVisible();

    await startSetup(page);
    await turnOn(page);
    // The codes stay up until they are saved, even though two-factor is already on.
    await expect(page).toHaveURL(/\/two-factor\/setup/);
    await page.getByRole("button", { name: "I've saved them" }).click();
    await expect(page).toHaveURL(/\/bookings$/);
  });
});
