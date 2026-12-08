import { type Browser, expect, type Page, test } from "@playwright/test";
import { APP_ROUTES, type AppRoute } from "./routes";
import { closeWorldPool, seed, TZ, type World } from "./world";

/**
 * The shell's rules (docs/04-development/ui-shell.md), held on every signed-in page of routes.ts,
 * at 1440 and 390 px:
 *  - one nav column: the app's nav, or inside Settings or the event type editor that one's nav in
 *    its place (in the drawer on a phone), never both;
 *  - one width system: a `list` page's content spans the main view less a 16 px gutter on each side,
 *    a `form` page's is one column of at most 760 px; the editor's settings column is 600 px with
 *    the preview beside it from 1120 px of main view, and a form's width below that; all start
 *    16 px in from the main view;
 *  - one header: the 48 px top bar flush with the main view, the icon and name of the sidebar row
 *    the page lights up, then its levels; the actions at the right end, the primary action first
 *    and the ⋮ last.
 * Each width is one test that walks every page with soft checks, so one run names every page that
 * breaks a rule, not just the first.
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(10 * 60_000);

const SIGNED_IN = APP_ROUTES.filter((r): r is AppRoute & { kind: NonNullable<AppRoute["kind"]> } => r.kind !== undefined && !r.menu);
const GUTTER = 16;
const FORM_MAX = 760;
/** The editor (features/event-types/editor/editor-frame.tsx): settings column and preview from this main view width. */
const EDITOR_SETTINGS = 600;
const EDITOR_SPLIT = 1120;
/** Sub-pixel rounding between boxes. */
const NEAR = 1;

let world: World;
test.beforeAll(async ({ browser }) => {
  world = await seed(browser);
});
test.afterAll(closeWorldPool);

async function open(browser: Browser, route: AppRoute, width: number) {
  const phone = width < 600;
  const context = await browser.newContext({
    viewport: { width, height: phone ? 844 : 900 },
    isMobile: phone,
    hasTouch: phone,
    timezoneId: TZ,
    locale: "en-US",
    storageState: world.state[route.as],
  });
  const page = await context.newPage();
  const response = await page.goto(route.path(world));
  expect(response?.status(), `${route.name} answers`).toBeLessThan(400);
  await page.waitForLoadState("networkidle");
  return { context, page };
}

/** The element's box; a page without it fails at once rather than waiting out the test. */
const box = async (page: Page, selector: string) => {
  const b = await page.locator(selector).first().boundingBox({ timeout: 5_000 }).catch(() => null);
  if (!b) throw new Error(`no ${selector}`);
  return b;
};

/** Every nav column on the page that is drawn (in the sidebar, the rail or the open drawer). */
const visibleNavs = (page: Page) =>
  page.locator("[data-shell=nav]").evaluateAll((navs) =>
    navs.filter((n) => (n as HTMLElement).offsetParent !== null && n.getBoundingClientRect().width > 0).map((n) => n.getAttribute("data-nav")),
  );

const check = expect.soft;

async function checkWidth(page: Page, route: AppRoute & { kind: string }) {
  const main = await box(page, "[data-shell=main]");
  await check(page.locator("[data-page-kind]"), "the page names its kind").toHaveAttribute("data-page-kind", route.kind);
  const content = await box(page, "[data-shell=content]");
  check(Math.abs(content.x - (main.x + GUTTER)), `${route.name}: content starts 16 px in`).toBeLessThanOrEqual(NEAR);
  const room = main.width - 2 * GUTTER;
  const split = route.kind === "editor" && main.width >= EDITOR_SPLIT;
  const expected = route.kind === "list" ? room : split ? EDITOR_SETTINGS : Math.min(FORM_MAX, room);
  check(Math.abs(content.width - expected), `${route.name}: ${route.kind} width ${expected}, got ${content.width}`).toBeLessThanOrEqual(NEAR);
  if (route.kind !== "editor") return;
  // The preview: beside the settings column with room, else behind the Settings / Preview switch.
  const views = page.locator("[data-shell=editor-views]");
  await check(page.locator("#editor-preview"), `${route.name}: the preview ${split ? "beside the settings" : "waits behind its tab"}`).toBeVisible({ visible: split });
  await check(views, `${route.name}: the Settings / Preview switch ${split ? "hidden" : "shown"}`).toBeVisible({ visible: !split });
  if (split) {
    const preview = await box(page, "#editor-preview");
    check(Math.round(preview.x + preview.width), `${route.name}: the preview ends 16 px before the main view's right`).toBeGreaterThanOrEqual(Math.round(main.x + main.width - GUTTER - NEAR));
  }
}

async function checkHeader(page: Page, route: AppRoute) {
  const main = await box(page, "[data-shell=main]");
  await check(page.locator("[data-shell=top-bar]"), "one top bar").toHaveCount(1);
  const bar = await box(page, "[data-shell=top-bar-row]");
  check(bar.height, `${route.name}: the top bar is 48 px`).toBe(48);
  check(Math.abs(bar.x - main.x) + Math.abs(bar.width - main.width), `${route.name}: the top bar spans the main view`).toBeLessThanOrEqual(NEAR);
  check(Math.abs(bar.y - main.y), `${route.name}: the top bar is the first thing in the main view`).toBeLessThanOrEqual(NEAR);
  await check(page.locator("[data-shell=top-bar] [data-icon]"), `${route.name}: the place's icon`).toHaveCount(1);
  await check(page.locator("[data-shell=top-bar] h1"), `${route.name}: one title`).toHaveCount(1);

  const actions = page.locator("[data-shell=top-bar-actions]");
  if ((await actions.count()) === 0) return;
  const right = await box(page, "[data-shell=top-bar-actions]");
  // The row's right padding is 12 px.
  check(Math.abs(right.x + right.width - (bar.x + bar.width - 12)), `${route.name}: the actions end at the bar's right`).toBeLessThanOrEqual(NEAR);
  const order = await actions.evaluate((el) =>
    [...el.querySelectorAll("[data-primary-action], [aria-haspopup=menu]")].map((n) => (n.hasAttribute("data-primary-action") ? "primary" : "menu")),
  );
  const primary = order.indexOf("primary");
  const menu = order.lastIndexOf("menu");
  if (primary >= 0) check(primary, `${route.name}: the primary action comes first`).toBe(0);
  if (primary >= 0 && menu >= 0) check(primary, `${route.name}: the primary action before the ⋮`).toBeLessThan(menu);
}

/**
 * The title and the icon are the ones of the row the sidebar lights up. In the editor the sidebar is
 * the editor's sections: it lights up the section, and the title stays the place the editor belongs to.
 */
async function checkPlace(page: Page, route: AppRoute) {
  const rows = page.locator("[data-shell=nav] [aria-current=page]").locator("visible=true");
  await check(rows, `${route.name}: the sidebar lights up one row`).toHaveCount(1);
  if ((await rows.count()) !== 1) return;
  const label = (await rows.getAttribute("title")) ?? "";
  if (route.kind === "editor") {
    const place = route.path(world).startsWith("/teams") ? "Teams" : "Event types";
    check(label, `${route.name}: lights up ${route.place}`).toBe(route.place);
    await check(page.locator("[data-shell=top-bar] h1"), `${route.name}: the title is ${place}`).toHaveText(place);
    return;
  }
  const icon = await rows.locator("[data-icon]").getAttribute("data-icon");
  await check(page.locator("[data-shell=top-bar] h1"), `${route.name}: the title is the lit row's name`).toHaveText(label);
  await check(page.locator("[data-shell=top-bar] [data-icon]"), `${route.name}: the icon is the lit row's`).toHaveAttribute("data-icon", icon ?? "");
  if (route.place) check(label, `${route.name}: lights up ${route.place}`).toBe(route.place);
}

/** The nav column a page shows: the app's, or the one that takes its place. */
const navOf = (route: AppRoute) => (route.kind === "editor" ? "editor" : route.path(world).startsWith("/settings") ? "settings" : "app");

test("every page keeps the shell's rules at 1440", async ({ browser }) => {
  for (const route of SIGNED_IN) {
    await test.step(route.name, async () => {
      const { context, page } = await open(browser, route, 1440);
      try {
        check(await visibleNavs(page), `${route.name}: one nav column`).toEqual([navOf(route)]);
        await check(page.locator("[data-shell=main] [data-shell=nav], [data-shell=main] [data-settings-nav]"), `${route.name}: no nav in the page`).toHaveCount(0);
        await checkWidth(page, route);
        await checkHeader(page, route);
        await checkPlace(page, route);
      } catch (error) {
        // A page that cannot be measured at all is a failure of its own; the walk goes on.
        check(String(error), `${route.name} could be checked`).toBe("");
      } finally {
        await context.close();
      }
    });
  }
});

test("every page keeps the shell's rules at 390", async ({ browser }) => {
  for (const route of SIGNED_IN) {
    await test.step(route.name, async () => {
      const { context, page } = await open(browser, route, 390);
      try {
        check(await visibleNavs(page), `${route.name}: no nav column beside the page on a phone`).toEqual([]);
        await checkWidth(page, route);
        await checkHeader(page, route);
        await page.getByRole("button", { name: "Open menu" }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        check(await visibleNavs(page), `${route.name}: the drawer holds the one nav`).toEqual([navOf(route)]);
        await checkPlace(page, route);
      } catch (error) {
        // A page that cannot be measured at all is a failure of its own; the walk goes on.
        check(String(error), `${route.name} could be checked`).toBe("");
      } finally {
        await context.close();
      }
    });
  }
});
