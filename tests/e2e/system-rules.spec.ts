import { expect, type Page, test } from "@playwright/test";
import { configureProfile, createEventType, execSql, signUpVerified } from "./helpers";

const STRICT = process.env.RULES_STRICT === "1";

// No skeleton placeholders anywhere: while a page loads, it draws in its final shape and leaves the
// main view empty or shows one quiet line. An observer installed before the page's own HTML parses
// records any skeleton (a pulsing block or a `data-slot=skeleton`) that is ever inserted, even for
// one frame before hydration.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __skeletons: string[] };
    w.__skeletons = [];
    const SKELETON = "[data-slot=skeleton], .animate-pulse";
    const scan = (node: Node) => {
      if (!(node instanceof Element)) return;
      for (const el of [node, ...node.querySelectorAll(SKELETON)]) {
        if (el.matches(SKELETON)) w.__skeletons.push(el.outerHTML.slice(0, 80));
      }
    };
    new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach(scan)))
      .observe(document, { childList: true, subtree: true });
  });
});

async function expectNoSkeleton(page: Page, href: string) {
  expect(await page.evaluate(() => (window as unknown as { __skeletons: string[] }).__skeletons), `skeleton on ${href}`).toEqual([]);
}

async function places(page: Page) {
  // Open every parent so its children are listed too: visit each top-level item and collect links.
  const hrefs = new Set<string>();
  const top = await page.locator("[data-shell=panel] [data-shell=nav-item]").evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).getAttribute("href")!));
  for (const href of top) {
    hrefs.add(href);
    await page.goto(href);
    for (const h of await page.locator("[data-shell=panel] [data-shell=nav-item]").evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).getAttribute("href")!))) hrefs.add(h);
  }
  return [...hrefs];
}

async function checkPage(page: Page, href: string) {
  await page.goto(href);
  await page.waitForLoadState("networkidle");
  await expectNoSkeleton(page, href);
  const bar = page.locator("[data-shell=top-bar]");
  const glyph = bar.locator("[data-icon]");
  const config = (await bar.getAttribute("data-config-page")) !== null;
  if ((await glyph.count()) === 0 && !config) {
    test.info().annotations.push({ type: "not yet on the system rules", description: href });
    expect(STRICT, `${href} has no rules-following top bar`).toBe(false);
    return;
  }
  // The top bar spans the main view edge to edge: not shifted past it, not inset.
  const [barBox, mainBox] = [await bar.boundingBox(), await page.locator("[data-shell=main]").boundingBox()];
  expect([barBox!.x, barBox!.width], `top bar not flush with the main view on ${href}`).toEqual([mainBox!.x, mainBox!.width]);
  const item = page.locator("[data-shell=panel] [aria-current=page]").first();
  const itemName = (await item.innerText()).split("\n")[0].trim();
  if (config) {
    // S13: a configuration page (layout standard B) names the place on the left with no icon, earlier
    // levels as links before it; it saves on change, so no Save button anywhere. Settings opens on its
    // first section, so its title is that section's name.
    const title = bar.locator("h1");
    if (itemName !== "Settings") await expect(title).toHaveText(itemName);
    else await expect(title).not.toBeEmpty();
    expect(await title.locator("svg").count(), `an icon in the title on ${href}`).toBe(0);
    await expect(page.locator("[data-shell=main]").getByRole("button", { name: /^save/i })).toHaveCount(0);
  } else {
    // S1: the top bar names the picked panel item, with its icon (a child borrows its parent's).
    await expect(bar.locator("h1")).toHaveText(itemName);
    const itemIcon = await item.evaluate((el) => {
      const own = el.querySelector("[data-icon]");
      if (own) return own.getAttribute("data-icon");
      // A child sits in its parent's wrapper, after the parent's own link.
      return el.parentElement?.querySelector(":scope > a [data-icon]")?.getAttribute("data-icon") ?? null;
    });
    expect(await glyph.getAttribute("data-icon")).toBe(itemIcon);
  }
  // S2: at most one primary in the top bar; no primary in the main view outside a form or a sheet.
  expect(await bar.locator("[data-slot=button][data-variant=default]").count()).toBeLessThanOrEqual(1);
  expect(await page.locator("[data-shell=main] [data-slot=button][data-variant=default]").evaluateAll(
    (els) => els.filter((e) => !e.closest("form") && !e.closest("[data-shell=sheet]") && !e.closest("[data-shell=top-bar]")).length)).toBe(0);
  // S4: no link out of the app in the top bar.
  expect(await page.locator("[data-shell=top-bar-row] > a[target=_blank], [data-shell=top-bar-row] > div > a[target=_blank]").count()).toBe(0);
  // S6: every element with its own text computes 13 px, except the top bar's title and path at 15 px
  // (layout standard B). The sidebar keeps the standard's own sizes (A1, A2: 14 px rows, 12 px counts);
  // other stated exceptions carry data-type-exception.
  const off = await page.evaluate(() => {
    const roots = document.querySelectorAll("[data-shell=top-bar], [data-shell=view-row], [data-shell=main], [data-shell=sheet]");
    const bad: string[] = [];
    for (const root of roots) for (const el of root.querySelectorAll<HTMLElement>("*")) {
      if (el.closest("[data-type-exception], input, textarea, select, svg") || !el.offsetParent) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      const size = el.closest("[data-shell=top-bar-row]") && !el.closest("[data-slot=button]") ? "15px" : "13px";
      if (own && getComputedStyle(el).fontSize !== size) bad.push(`${el.tagName} "${el.textContent!.trim().slice(0, 30)}" ${getComputedStyle(el).fontSize}`);
    }
    return bad;
  });
  expect(off, `text not at 13 px on ${href}`).toEqual([]);
  // S3, S10, S11 when a sheet is open.
  const sheet = page.locator("[data-shell=sheet]:visible");
  if (await sheet.count()) {
    const head = sheet.locator("[data-shell=sheet-head]");
    await expect(head.locator("h2")).toBeVisible();
    await expect(head.getByRole("link", { name: "Close" })).toBeVisible();
    const bg = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await bg("[data-shell=sheet-head]")).toBe(await bg("[data-shell=top-bar]"));
    const foot = sheet.locator("[data-shell=sheet-foot]");
    if (await foot.count()) {
      expect(await bg("[data-shell=sheet-foot]")).toBe(await bg("[data-shell=top-bar]"));
      await expect(foot.locator("[data-sheet-action]")).toHaveAttribute("aria-keyshortcuts", /Enter/);
      expect(await sheet.locator("[data-shell=sheet-head] ~ * [data-slot=button][data-variant=default]").count()).toBe(0); // no action in the body
    }
  }
}

test("every place follows the system rules at 1440", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const email = await signUpVerified(page, "Rita Rules", "rules");
  await execSql(`UPDATE "user" SET role = 'admin' WHERE email = $1`, [email]);
  await page.reload();
  for (const href of await places(page)) await checkPage(page, href);
});

test("one bar on a phone (390) on every place", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUpVerified(page, "Pia Phone", "rulesp");
  await page.setViewportSize({ width: 1440, height: 900 });
  const hrefs = await places(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const href of hrefs) {
    await page.goto(href);
    if ((await page.locator("[data-shell=top-bar] [data-icon], [data-shell=top-bar][data-config-page]").count()) === 0) continue;
    await expect(page.locator("header:visible")).toHaveCount(1);
    expect((await page.locator("[data-shell=top-bar]").boundingBox())!.height).toBe(49); // 48 + border
    // The hamburger is in the top bar itself: no other row sits above it.
    await expect(page.getByRole("button", { name: "Open menu" }).filter({ visible: true })).toHaveCount(1);
    expect((await page.locator("[data-shell=top-bar]").boundingBox())!.y, `a row above the top bar on ${href}`).toBe(0);
    // Below 600 px a bar button shows only its icon, on a 28 px square.
    const wide = await page.locator("[data-shell=top-bar] [data-slot=button][data-size=bar]:visible").evaluateAll((els) =>
      els.filter((el) => el.querySelector(":scope > .max-medium\\:sr-only") && el.getBoundingClientRect().width !== 28).map((el) => el.outerHTML.slice(0, 80)));
    expect(wide, `bar buttons wider than their icon on ${href}`).toEqual([]);
  }
});

test("the public booking page loads without a skeleton", async ({ page }) => {
  await signUpVerified(page, "Sam Skeleton", "rulesk");
  const username = `sam${Date.now().toString(36)}`;
  await configureProfile(page, username, "Europe/Istanbul");
  await createEventType(page, "Intro call");
  for (const href of [`/${username}`, `/${username}/intro-call`]) {
    await page.goto(href);
    await page.waitForLoadState("networkidle");
    await expectNoSkeleton(page, href);
  }
  await expect(page.locator('section[aria-label="Choose a date"]')).toBeVisible();
});
