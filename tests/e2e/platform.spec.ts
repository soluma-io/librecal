import { expect, test } from "./fixtures";
import { Pool } from "pg";
import { PASSWORD, resetRateLimits } from "./helpers";
import { uniqueEmail, waitForEmailLink } from "./mailpit";

/**
 * The platform API (ADR-0023, Stage 5) on a server with several organizations, as CI runs it: a
 * control plane makes an organization on its own host, the email invites its first admin, who
 * signs in there with an email link and becomes its administrator; a suspended organization's pages say it is not
 * available and its sign-in is refused. The API answers only on a host no organization has (here
 * 127.0.0.1), with PLATFORM_API_TOKEN.
 */

test.skip(!process.env.E2E_MULTI_TENANT || !process.env.PLATFORM_API_TOKEN, "needs MULTI_TENANT=true and PLATFORM_API_TOKEN (CI's E2E job)");
test.skip(({ browserName }) => browserName !== "chromium", "*.localhost resolves to this machine in Chromium");

const base = new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000");
const at = (host: string, path = "/") => `${base.protocol}//${host}${base.port ? `:${base.port}` : ""}${path}`;
const platform = (path: string) => at("127.0.0.1", `/api/platform/v1${path}`);
const authorization = { authorization: `Bearer ${process.env.PLATFORM_API_TOKEN}` };
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

let pool: Pool;
test.beforeAll(() => {
  pool = new Pool({ connectionString: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL, max: 1 });
});
test.afterAll(async () => {
  await pool.end();
});

test("a control plane makes an organization, invites its first admin and suspends it", async ({ browser, request }) => {
  const slug = `e2e-gamma-${Date.now().toString(36)}`;
  const host = `${slug}.localhost`;
  const email = uniqueEmail("gamma-admin");

  // Not on a host that serves an organization, and not without the token.
  expect((await request.get(at(base.hostname, "/api/platform/v1/organizations"), { headers: authorization })).status()).toBe(404);
  expect((await request.get(platform("/organizations"), { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);

  const created = await request.post(platform("/organizations"), {
    headers: authorization,
    data: { slug, name: "Gamma", firstAdminEmail: email, host, plan: "e2e", seatLimit: 3 },
  });
  expect(created.status()).toBe(201);
  expect(await created.json()).toMatchObject({ id: slug, status: "active", plan: "e2e", seatLimit: 3, primaryHost: host });

  // The invitation points at the organization's own host, where the email link makes the account.
  await waitForEmailLink(email, /invit/i, new RegExp(`${escape(at(host))}\\S+`));
  await resetRateLimits();
  const page = await (await browser.newContext()).newPage();
  await page.goto(at(host, "/login"));
  await page.getByRole("button", { name: /email link instead/i }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("status")).toContainText(/check your inbox/i);
  await page.goto(await waitForEmailLink(email, /sign in/i, new RegExp(`${escape(at(host))}\\S+`)));
  await expect(page).not.toHaveURL(/\/login/);
  const [admin] = (await pool.query(`SELECT organization_id, role FROM "user" WHERE email = $1`, [email])).rows;
  expect(admin).toEqual({ organization_id: slug, role: "admin" });

  // Anyone else finds sign-ups closed: the new organization is invite-only.
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(at(host, "/signup"));
  await expect(stranger.getByRole("button", { name: "Create account" })).toHaveCount(0);

  const usage = await request.get(platform(`/organizations/${slug}/usage`), { headers: authorization });
  expect(await usage.json()).toMatchObject({ organizationId: slug, seats: { used: 1, limit: 3 } });

  // Suspended: pages say so, sign-in is refused, and the data stays.
  const suspended = await request.patch(platform(`/organizations/${slug}`), { headers: authorization, data: { status: "suspended" } });
  expect(suspended.status()).toBe(200);
  await expect(async () => {
    await stranger.goto(at(host, "/login"));
    await expect(stranger.getByRole("heading", { name: "Not available" })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  // The notice is a refusal, like the API's: 403, kept out of search engines. The probes still answer.
  const notice = await request.get(at(host, "/login"));
  expect(notice.status()).toBe(403);
  expect(notice.headers()["x-robots-tag"]).toBe("noindex");
  expect(await notice.text()).toContain("Not available");
  for (const probe of ["/api/health", "/api/health/live"]) expect((await request.get(at(host, probe))).status(), probe).toBe(200);
  const signIn = await request.post(at(host, "/api/auth/sign-in/email"), { data: { email, password: PASSWORD }, headers: { origin: at(host) } });
  expect(signIn.status()).toBe(403);
  expect(await signIn.json()).toMatchObject({ code: "ORGANIZATION_SUSPENDED" });
  expect((await pool.query(`SELECT count(*)::int AS n FROM "user" WHERE organization_id = $1`, [slug])).rows[0].n).toBe(1);

  // And back.
  expect((await request.patch(platform(`/organizations/${slug}`), { headers: authorization, data: { status: "active" } })).status()).toBe(200);
  await expect(async () => {
    await stranger.goto(at(host, "/login"));
    await expect(stranger.getByLabel("Email")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
});
