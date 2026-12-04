import { mkdirSync } from "node:fs";
import path from "node:path";
import { type Page, test } from "@playwright/test";
import { execSql } from "../../tests/e2e/helpers";
import { midMorningZone, ROOT, seed, signUp } from "./demo";

/**
 * Redesign screenshots (not committed): every screen at 390, 768 and 1440, light and dark, into
 * DESIGN_SHOTS_DIR (default test-results/design). DESIGN_SCREENS=a,b limits the screens.
 * The demo user is made an admin so the admin screens and the Administration item are captured.
 * Needs DATABASE_URL (or E2E_DATABASE_URL) in the environment: run after `set -a && . ./.env && set +a`.
 */
const USER = process.env.DEMO_USER ?? "dana";
const EMAIL = `${USER}@demo.opencalendar.test`;
const OUT = path.resolve(ROOT, process.env.DESIGN_SHOTS_DIR ?? "test-results/design");
const ONLY = process.env.DESIGN_SCREENS?.split(",").map((s) => s.trim()).filter(Boolean);
const TZ = midMorningZone();
const VIEWPORTS = [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }];
const SCHEMES = ["light", "dark"] as const;

const firstHref = async (page: Page, list: string, selector: string) => {
  await page.goto(list);
  return (await page.locator(selector).first().getAttribute("href")) ?? list;
};
type Screen = { name: string; guest?: boolean; path: (page: Page) => Promise<string> };
const at = (p: string) => async () => p;
const SCREENS: Screen[] = [
  { name: "home", path: at("/dashboard") },
  { name: "bookings", path: at("/bookings") },
  { name: "event-types", path: at("/event-types") },
  { name: "event-type-editor", path: (p) => firstHref(p, "/event-types", 'main a[href^="/event-types/"]:not([href$="/new"])') },
  { name: "availability", path: at("/availability") },
  { name: "troubleshoot", path: at("/availability/troubleshoot") },
  { name: "teams-index", path: at("/teams") },
  { name: "teams", path: (p) => firstHref(p, "/teams", 'main a[href^="/teams/"]') },
  { name: "settings", path: at("/settings/profile") },
  { name: "calendars", path: at("/settings/calendars") },
  { name: "webhooks", path: at("/settings/webhooks") },
  { name: "apps", path: at("/settings/apps") },
  { name: "routing-forms", path: at("/routing-forms") },
  { name: "admin", path: at("/admin") },
  { name: "booking", guest: true, path: at(`/${USER}/demo`) },
  { name: "user-page", guest: true, path: at(`/${USER}`) },
  { name: "login", guest: true, path: at("/login") },
  { name: "signup", guest: true, path: at("/signup") },
];

test("design screenshots", async ({ browser }) => {
  test.setTimeout(900_000);
  mkdirSync(OUT, { recursive: true });
  seed("--reset", EMAIL, USER);
  const setup = await browser.newContext({ timezoneId: TZ, locale: "en-US" });
  await signUp(await setup.newPage(), "Dana Ortiz", EMAIL);
  await execSql(`UPDATE "user" SET role = 'admin' WHERE email = $1`, [EMAIL]);
  seed(EMAIL, USER, TZ);
  const storageState = await setup.storageState();
  await setup.close();
  for (const screen of SCREENS.filter((s) => !ONLY || ONLY.includes(s.name))) {
    for (const viewport of VIEWPORTS) {
      for (const colorScheme of SCHEMES) {
        const context = await browser.newContext({
          viewport,
          deviceScaleFactor: 1,
          colorScheme,
          timezoneId: TZ,
          locale: "en-US",
          storageState: screen.guest ? undefined : storageState,
        });
        const page = await context.newPage();
        await page.goto(await screen.path(page));
        await page.waitForLoadState("networkidle");
        await page.addStyleTag({ content: "nextjs-portal{display:none!important} *{caret-color:transparent!important}" });
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: path.join(OUT, `${screen.name}-${viewport.width}-${colorScheme}.png`), animations: "disabled" });
        await context.close();
      }
    }
  }
});
