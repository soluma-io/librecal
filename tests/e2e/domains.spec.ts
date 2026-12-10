import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { Pool } from "pg";
import { PASSWORD, resetRateLimits, sectionAdd, waitForHydration } from "./helpers";
import { uniqueEmail, waitForEmailLink } from "./mailpit";

/**
 * Custom domains (ADR-0023, Stage 7) on a server with several organizations, as CI runs it: an
 * organization's administrator adds `book.{slug}.localhost` in Settings > General, sees the TXT and
 * CNAME records to create, and removes it again. Once the domain is verified (here straight in the
 * database: no DNS serves `*.localhost`), it serves the organization's booking pages, and its
 * sign-in redirects to the organization's own subdomain. Chromium sends every `*.localhost` to
 * this machine.
 */

test.skip(!process.env.E2E_MULTI_TENANT, "needs a server with MULTI_TENANT=true (CI's E2E job)");
test.skip(({ browserName }) => browserName !== "chromium", "*.localhost resolves to this machine in Chromium");

const base = new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000");
const at = (host: string, path = "/") => `${base.protocol}//${host}${base.port ? `:${base.port}` : ""}${path}`;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const slug = `e2e-dom-${Date.now().toString(36)}`;
const ORG = { id: slug, slug, name: "Domains Org", host: `${slug}.localhost` };
const CUSTOM = `book.${slug}.localhost`;

let pool: Pool;
const sql = async <T = Record<string, unknown>>(text: string, values: unknown[] = []) => (await pool.query(text, values)).rows as T[];

test.beforeAll(async () => {
  // The owner's connection: `organization_domain` is server-wide, the app role only reads it.
  pool = new Pool({ connectionString: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL, max: 2 });
  await sql(`INSERT INTO organization (id, name, slug) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`, [ORG.id, ORG.name, ORG.slug]);
  await sql(`INSERT INTO organization_domain (host, organization_id, is_primary) VALUES ($1, $2, true) ON CONFLICT (host) DO NOTHING`, [ORG.host, ORG.id]);
});

test.afterAll(async () => {
  await sql(`DELETE FROM organization_domain WHERE host = $1`, [CUSTOM]);
  await pool.end();
});

/** Signs up on the organization's host, opens the emailed link there, and makes the account its administrator. */
async function adminAt(browser: Browser, host: string): Promise<Page> {
  const email = uniqueEmail("domains-admin");
  await resetRateLimits();
  const page = await (await browser.newContext()).newPage();
  await page.goto(at(host, "/signup"));
  await page.getByLabel("Name").fill("Dora Admin");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/check-email/);
  await page.goto(await waitForEmailLink(email, /verify/i, new RegExp(`${escape(at(host))}\\S+`)));
  await expect(page).toHaveURL(new RegExp(`^${escape(at(host, "/home"))}`));
  await sql(`UPDATE "user" SET role = 'admin' WHERE email = $1`, [email]);
  return page;
}

/** A person with a booking page in the organization. */
async function seedHost(name: string, username: string) {
  const userId = randomUUID();
  await sql(`INSERT INTO "user" (id, organization_id, name, email, email_verified, username) VALUES ($1, $2, $3, $4, true, $5)`, [
    userId,
    ORG.id,
    name,
    `${username}-${ORG.slug}@example.com`,
    username,
  ]);
  await sql(`INSERT INTO event_type (id, organization_id, owner_user_id, title, slug, duration_minutes) VALUES ($1, $2, $3, 'Intro call', 'intro', 30)`, [
    randomUUID(),
    ORG.id,
    userId,
  ]);
}

test("an administrator adds a custom domain, sees its DNS records, and it serves once verified", async ({ browser, request }) => {
  const page = await adminAt(browser, ORG.host);
  const username = `nora${Date.now().toString(36)}`;
  await seedHost("Nora at Domains Org", username);

  await test.step("Settings > General lists the organization's own address as its primary domain", async () => {
    await page.goto(at(ORG.host, "/settings/general"));
    await expect(page.getByRole("heading", { name: "Domains", exact: true })).toBeVisible();
    const own = page.getByTestId(`domain-row-${ORG.host}`);
    await expect(own).toContainText("Subdomain");
    await expect(own).toContainText("Primary");
  });

  await test.step("adding a domain opens its DNS records", async () => {
    await waitForHydration(page);
    await sectionAdd(page, "Domains", "Add domain").click();
    const sheet = page.locator("[data-shell=sheet]");
    await sheet.getByLabel("Domain", { exact: true }).fill(`https://${CUSTOM.toUpperCase()}/`);
    await sheet.getByRole("button", { name: /^Add domain/ }).click();
    await expect(page).toHaveURL(new RegExp(`\\?domain=${escape(CUSTOM)}$`));
    await expect(sheet.getByRole("heading", { name: CUSTOM, exact: true })).toBeVisible();
    await expect(sheet.getByTestId("domain-status")).toHaveText("Waiting for verification");

    const [{ verification_token: token }] = await sql<{ verification_token: string }>(`SELECT verification_token FROM organization_domain WHERE host = $1`, [CUSTOM]);
    expect(token).toMatch(/^mp-[0-9a-f]{32}$/);
    await expect(sheet.getByTestId("domain-txt-type")).toHaveText("TXT");
    await expect(sheet.getByTestId("domain-txt-name")).toHaveText(`_meetpad-challenge.${CUSTOM}`);
    await expect(sheet.getByTestId("domain-txt-value")).toHaveText(token);
    await expect(sheet.getByTestId("domain-cname-type")).toHaveText("CNAME");
    await expect(sheet.getByTestId("domain-cname-name")).toHaveText(CUSTOM);
    await expect(sheet.getByTestId("domain-cname-value")).toHaveText(ORG.host);
    await expect(sheet.getByRole("button", { name: "Copy TXT Value" })).toBeVisible();

    // No DNS serves *.localhost: Verify now says the record isn't there (or that the lookup failed).
    await sheet.getByRole("button", { name: /^Verify now/ }).click();
    await expect(sheet.getByRole("alert")).toHaveText(/No TXT record was found yet|The DNS lookup failed/, { timeout: 20_000 });
    await expect(sheet.getByTestId("domain-last-check")).not.toHaveText("Not checked yet");
    expect((await request.get(at(CUSTOM, `/${username}`))).status()).toBe(404);

    await sheet.locator("[data-sheet-cancel]").click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId(`domain-row-${CUSTOM}`)).toContainText("Waiting for verification");
  });

  await test.step("verified, the domain serves the organization's booking pages and sends sign-in to its subdomain", async () => {
    await sql(`UPDATE organization_domain SET verified_at = now() WHERE host = $1`, [CUSTOM]);
    // The server remembers an unknown host for a few seconds.
    await expect(async () => {
      const response = await request.get(at(CUSTOM, `/${username}`));
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain("Nora at Domains Org");
    }).toPass({ timeout: 30_000 });
    const login = await request.get(at(CUSTOM, "/login"), { maxRedirects: 0 });
    expect(login.status()).toBe(307);
    expect(login.headers().location).toBe(at(ORG.host, "/login"));

    await page.reload();
    await expect(page.getByTestId(`domain-row-${CUSTOM}`)).toContainText("Verified");
  });

  await test.step("removing the domain asks first, then takes it off the list", async () => {
    const row = page.getByTestId(`domain-row-${CUSTOM}`);
    await row.getByRole("button", { name: `More actions for ${CUSTOM}` }).click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(`Remove ${CUSTOM}?`);
    await dialog.getByRole("button", { name: "Remove" }).click();
    await expect(row).toHaveCount(0);
    expect(await sql(`SELECT host FROM organization_domain WHERE host = $1`, [CUSTOM])).toEqual([]);
    await expect(page.getByTestId(`domain-row-${ORG.host}`)).toContainText("Primary");
  });
});
