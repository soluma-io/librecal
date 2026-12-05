import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  configureProfile,
  createEventType,
  execSql,
  expectAccessible,
  expectSaved,
  guardBrowserErrors,
  pickOption,
  signUpVerified,
  waitForHydration,
} from "./helpers";
import { uniqueEmail, waitForEmail } from "./mailpit";

/**
 * Instance administration (ADM-009, ADM-011): branding, footer, theme, emails, platform settings
 * and account management, as an admin and as everyone else. Branding, Theme, Emails and Platform
 * are configuration pages (rule 13): they save each change by itself and show a refusal at its field. Runs in order; the last test (and
 * afterAll, as a backstop) puts the instance back to its defaults for the other specs.
 */
test.describe.configure({ mode: "serial" });
guardBrowserErrors();

const APP_NAME = `Acme Meet ${Date.now()}`;
// 1×1 transparent PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

let admin: Page;
let memberEmail: string;
let member: Page;

async function freshPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

const save = expectSaved;

test.afterAll(async () => {
  await execSql("DELETE FROM instance_settings");
  await execSql("DELETE FROM instance_asset");
});

test("members can't reach the admin area", async ({ browser }) => {
  member = await freshPage(browser);
  memberEmail = await signUpVerified(member, "Member Mo", "member");
  await expect(member.getByRole("link", { name: "Overview" })).toHaveCount(0);
  await member.goto("/admin/branding");
  await expect(member).toHaveURL(/\/dashboard$/);
});

test("an admin sees the admin area", async ({ browser }) => {
  admin = await freshPage(browser);
  const email = await signUpVerified(admin, "Admin Ada", "admin");
  await execSql(`UPDATE "user" SET role = 'admin' WHERE email = $1`, [email]);
  await admin.reload();
  await admin.getByRole("link", { name: "Overview" }).click();
  await expect(admin.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(admin.getByText("Active administrators")).toBeVisible();
  await expectAccessible(admin);
});

test("branding renames the app and controls the footer (ADM-011)", async ({ browser }) => {
  await admin.goto("/admin/branding");
  await waitForHydration(admin);
  await expectAccessible(admin);
  // Administration / Branding on the left, the title centred, no Save button.
  const bar = admin.locator("[data-shell=top-bar]");
  await expect(bar.getByRole("navigation", { name: "Path" }).getByRole("link", { name: "Administration" })).toHaveAttribute("href", "/admin");
  await expect(bar.locator("h1")).toHaveText("Branding");
  await expect(admin.getByRole("button", { name: /^Save/ })).toHaveCount(0);
  // A blank app name is refused at its field and the saved name stays.
  await admin.getByLabel("App name").fill("");
  await expect(admin.getByText("App name is required")).toBeVisible();
  await admin.getByLabel("App name").fill(APP_NAME);
  await save(admin);
  await admin.getByRole("switch", { name: /Hide “Powered by LibreCal”/ }).click();
  await save(admin);

  await admin.goto("/dashboard");
  await expect(admin).toHaveTitle(new RegExp(`· ${APP_NAME}$`));
  await expect(admin.getByRole("link", { name: APP_NAME }).first()).toBeVisible();
  const footer = admin.locator("footer").last();
  await expect(footer).not.toContainText("Powered by");
  await expect(footer.getByRole("link", { name: "Source code (AGPL-3.0)" })).toBeVisible();

  // Hiding the source link moves it to /about, which always offers the code.
  await admin.goto("/admin/branding");
  await waitForHydration(admin);
  await admin.getByRole("switch", { name: "Hide the source code link" }).click();
  await expect(admin.getByText(/AGPL-3.0 \(section 13\)/)).toBeVisible();
  await save(admin);

  const visitor = await freshPage(browser);
  await visitor.goto("/login");
  await expect(visitor.locator("footer")).toHaveCount(0);
  await visitor.goto("/about");
  await expect(visitor.getByRole("heading", { name: APP_NAME })).toBeVisible();
  await expect(visitor.getByRole("link", { name: /^https?:\/\// })).toBeVisible();
  await visitor.context().close();
});

test("uploads a favicon served from the database (ADM-011)", async () => {
  await admin.goto("/admin/branding");
  await waitForHydration(admin);
  // Picking the file uploads it.
  await admin.locator("#asset-favicon").setInputFiles({ name: "icon.png", mimeType: "image/png", buffer: PNG });
  await expect(admin.getByRole("img", { name: "Current favicon" })).toBeVisible();

  const href = await admin.locator('link[rel="icon"]').first().getAttribute("href");
  expect(href).toMatch(/^\/api\/branding\/favicon\?v=[0-9a-f]{16}$/);
  const response = await admin.request.get(href!);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");
  expect(response.headers()["cache-control"]).toContain("immutable");
  expect(Buffer.from(await response.body())).toEqual(PNG);

  // A file that only claims to be an image is refused.
  await admin.locator("#asset-logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("<html></html>") });
  await expect(admin.getByText(/Unsupported file type/)).toBeVisible();
});

test("an uploaded logo fits the header instead of filling it (ADM-011)", async () => {
  // A 6:1 wordmark, cropped tight like most logo files.
  const wide = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 100" width="600" height="100"><rect width="600" height="100"/></svg>');
  await admin.goto("/admin/branding");
  await waitForHydration(admin);
  await admin.locator("#asset-logo").setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: wide });
  await expect(admin.getByRole("img", { name: "Current logo" })).toBeVisible();

  await admin.goto("/dashboard");
  const logo = admin.locator("aside a img").first();
  await expect(logo).toBeVisible();
  const box = await logo.boundingBox();
  expect(box?.width).toBeCloseTo(128, 0);
  expect(box?.height).toBeCloseTo(128 / 6, 0);

  await admin.goto("/admin/branding");
  await waitForHydration(admin);
  await admin.getByRole("button", { name: "Remove the logo", exact: true }).click();
  await expect(admin.getByRole("img", { name: "Current logo" })).toHaveCount(0);
});

test("theme colors apply everywhere and unreadable ones are refused (ADM-011)", async () => {
  await admin.goto("/admin/theme");
  await waitForHydration(admin);
  await expectAccessible(admin);
  await admin.getByLabel("Primary (light)", { exact: true }).fill("#f5f5f5");
  await expect(admin.getByText(/Too close to the light background/)).toBeVisible();
  await expect(admin.getByLabel("Primary (light)", { exact: true })).toHaveAttribute("aria-invalid", "true");

  await admin.getByLabel("Primary (light)", { exact: true }).fill("#1d4ed8");
  await save(admin);
  await admin.goto("/dashboard");
  await admin.evaluate(() => {
    localStorage.setItem("theme", "light");
    document.documentElement.classList.remove("dark");
  });
  const primary = await admin.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim());
  expect(primary).toBe("#1d4ed8");
});

test("surfaces follow the neutral base, background and sidebar colors, embeds included (ADM-011)", async ({ browser }) => {
  const username = `ada${Date.now().toString(36)}`;
  await configureProfile(admin, username, "UTC");
  await createEventType(admin, "Theme check", { minNotice: "0" });

  await admin.goto("/admin/theme");
  await waitForHydration(admin);
  await admin.getByLabel("Background (dark)", { exact: true }).fill("#d4d4d8");
  await expect(admin.getByText(/Too close to the text colors/)).toBeVisible();

  await pickOption(admin, admin.getByLabel("Neutral base", { exact: true }), "Stone");
  await admin.getByLabel("Background (light)", { exact: true }).fill("#fffdf8");
  await admin.getByLabel("Background (dark)", { exact: true }).fill("#202125");
  await admin.getByLabel("Sidebar (light)", { exact: true }).fill("#f6f0e6");
  await save(admin);
  // Reloaded (and not hovering the save button): the saved surfaces, the previews and the form pass axe.
  await admin.goto("/admin/theme");
  await waitForHydration(admin);
  await expect(admin.getByLabel("Background (light)", { exact: true })).toHaveValue("#fffdf8");
  await expectAccessible(admin);
  // The dashboard's side panel takes the sidebar color; the page keeps the background.
  await admin.goto("/dashboard");
  await expect(admin.locator("aside").first()).toHaveCSS("background-color", "rgb(246, 240, 230)");
  await expect(admin.locator("body")).toHaveCSS("background-color", "rgb(255, 253, 248)");
  await expectAccessible(admin);

  const PAPER = "rgb(255, 253, 248)";
  const GRAPHITE = "rgb(32, 33, 37)";
  const light = await browser.newContext({ colorScheme: "light" });
  const visitor = await light.newPage();
  await visitor.goto("/login");
  await expect(visitor.locator("body")).toHaveCSS("background-color", PAPER);
  // An embed that forces dark mode is dark inside a light page, on the instance's dark background.
  await visitor.goto(`/${username}/theme-check?embed=1&theme=dark`);
  await expect(visitor.locator("main")).toHaveCSS("background-color", GRAPHITE);
  await expect(visitor.locator("section[aria-label='Choose a date']")).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  await expectAccessible(visitor);
  await light.close();

  const dark = await browser.newContext({ colorScheme: "dark" });
  const night = await dark.newPage();
  await night.goto(`/${username}/theme-check`);
  await expect(night.locator("body")).toHaveCSS("background-color", GRAPHITE);
  await expect(night.locator("section[aria-label='Choose a date']")).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  await expectAccessible(night);
  await dark.close();
});

test("emails carry the instance name and footer (ADM-011)", async ({ browser }) => {
  await admin.goto("/admin/emails");
  await waitForHydration(admin);
  await expectAccessible(admin);
  // A button too light for a white email is refused at its field; the footer still saves.
  await admin.getByLabel("Button color", { exact: true }).fill("#fefefe");
  await expect(admin.getByText(/Too light for a button/)).toBeVisible();
  await admin.getByLabel("Footer text", { exact: true }).fill("Acme Inc., 1 Main Street");
  await expect(admin.locator("main form > [role=status]")).toHaveText("Not saved.");
  await admin.getByRole("button", { name: "Reset" }).click();
  await save(admin);
  await admin.reload();
  await expect(admin.getByLabel("Button color", { exact: true })).toHaveValue("");
  await expect(admin.getByLabel("Footer text", { exact: true })).toHaveValue("Acme Inc., 1 Main Street");

  const visitor = await freshPage(browser);
  const email = uniqueEmail("branded");
  await visitor.goto("/login");
  await visitor.getByRole("button", { name: /email link instead/i }).click();
  await visitor.getByLabel("Email").fill(email);
  await visitor.getByRole("button", { name: "Email me a sign-in link" }).click();
  const message = await waitForEmail(email, /sign in/i);
  // Plain-text rendering upper-cases headings.
  expect(message.text.toLowerCase()).toContain(`sign in to ${APP_NAME}`.toLowerCase());
  expect(message.text).not.toMatch(/librecal/i);
  expect(message.text).toContain("Acme Inc., 1 Main Street");
  await visitor.context().close();
});

test("platform settings control sign-ups and the sign-in notice (ADM-009)", async ({ browser }) => {
  await admin.goto("/admin/platform");
  await waitForHydration(admin);
  await expectAccessible(admin);
  await admin.getByLabel("Who can create an account").click();
  await admin.getByRole("option", { name: "Closed" }).click();
  await admin.getByLabel("Sign-in notice").fill("Ask IT for an account.");
  await save(admin);

  const visitor = await freshPage(browser);
  await visitor.goto("/signup");
  await expect(visitor.getByRole("heading", { name: "Sign-ups are closed" })).toBeVisible();
  await expect(visitor.getByTestId("login-message")).toHaveText("Ask IT for an account.");
  await visitor.context().close();
});

test("admins disable and promote accounts but can't lock themselves out (ADM-009)", async () => {
  await admin.goto(`/admin/users?q=${encodeURIComponent(memberEmail)}`);
  await waitForHydration(admin);
  await expectAccessible(admin);
  const row = admin.getByTestId(`user-row-${memberEmail}`);
  const menu = () => row.getByRole("button", { name: /^More actions for/ }).click();
  await menu();
  await admin.getByRole("menuitem", { name: "Disable" }).click();
  await expect(row.getByText("Disabled", { exact: true })).toBeVisible();

  await member.goto("/dashboard");
  await expect(member).toHaveURL(/\/login/);

  await menu();
  await admin.getByRole("menuitem", { name: "Enable" }).click();
  await expect(row.getByText("Disabled", { exact: true })).toHaveCount(0);
  await menu();
  await admin.getByRole("menuitem", { name: "Make admin" }).click();
  await expect(row.getByText("Administrator")).toBeVisible();

  await admin.goto("/admin/users?role=admin");
  await expect(admin.getByText("You", { exact: true })).toBeVisible();
});

test("restores the default branding", async () => {
  for (const [path, fill] of [
    ["/admin/branding", async () => {
      await admin.getByLabel("App name").fill("LibreCal");
      await admin.getByRole("switch", { name: /Hide “Powered by LibreCal”/ }).click();
      await admin.getByRole("switch", { name: "Hide the source code link" }).click();
    }],
    ["/admin/theme", async () => {
      await pickOption(admin, admin.getByLabel("Neutral base", { exact: true }), "Slate (default)");
      for (const label of ["Primary (light)", "Background (light)", "Background (dark)", "Sidebar (light)"]) {
        await admin.getByLabel(label, { exact: true }).fill("");
      }
    }],
    ["/admin/emails", async () => admin.getByLabel("Footer text", { exact: true }).fill("")],
    ["/admin/platform", async () => {
      await admin.getByLabel("Who can create an account").click();
      await admin.getByRole("option", { name: /^Server default/ }).click();
      await admin.getByLabel("Sign-in notice").fill("");
    }],
  ] as const) {
    await admin.goto(path);
    await waitForHydration(admin);
    await fill();
    await save(admin);
  }
  await admin.goto("/admin/branding");
  await admin.getByRole("button", { name: "Remove the favicon" }).click();
  await expect(admin.getByRole("img", { name: "Current favicon" })).toHaveCount(0);
  await admin.goto("/dashboard");
  await expect(admin.locator("footer").last()).toContainText("Powered by LibreCal");
});
