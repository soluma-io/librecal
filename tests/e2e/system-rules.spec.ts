import { expect, type Page, test } from "@playwright/test";
import { execSql, signUpVerified } from "./helpers";

const STRICT = process.env.RULES_STRICT === "1";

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
  const bar = page.locator("[data-shell=top-bar]");
  const glyph = bar.locator("[data-icon]");
  if ((await glyph.count()) === 0) {
    test.info().annotations.push({ type: "not yet on the system rules", description: href });
    expect(STRICT, `${href} has no rules-following top bar`).toBe(false);
    return;
  }
  const item = page.locator("[data-shell=panel] [aria-current=page]").first();
  // S1: the top bar names the picked panel item, with its icon (a child borrows its parent's).
  await expect(bar.locator("h1")).toHaveText((await item.innerText()).split("\n")[0].trim());
  const itemIcon = await item.evaluate((el) => {
    const own = el.querySelector("[data-icon]");
    if (own) return own.getAttribute("data-icon");
    // A child sits in its parent's wrapper, after the parent's own link.
    return el.parentElement?.querySelector(":scope > a [data-icon]")?.getAttribute("data-icon") ?? null;
  });
  expect(await glyph.getAttribute("data-icon")).toBe(itemIcon);
  // S2: at most one primary in the top bar; no primary in the main view outside a form or a sheet.
  expect(await bar.locator("[data-slot=button][data-variant=default]").count()).toBeLessThanOrEqual(1);
  expect(await page.locator("[data-shell=main] [data-slot=button][data-variant=default]").evaluateAll(
    (els) => els.filter((e) => !e.closest("form") && !e.closest("[data-shell=sheet]") && !e.closest("[data-shell=top-bar]")).length)).toBe(0);
  // S4: no link out of the app in the top bar.
  expect(await page.locator("[data-shell=top-bar-row] > a[target=_blank], [data-shell=top-bar-row] > div > a[target=_blank]").count()).toBe(0);
  // S6: every element with its own text computes 13 px (stated exceptions carry data-type-exception).
  const off = await page.evaluate(() => {
    const roots = document.querySelectorAll("[data-shell=panel], [data-shell=top-bar], [data-shell=view-row], [data-shell=main], [data-shell=sheet]");
    const bad: string[] = [];
    for (const root of roots) for (const el of root.querySelectorAll<HTMLElement>("*")) {
      if (el.closest("[data-type-exception], input, textarea, select, svg") || !el.offsetParent) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (own && getComputedStyle(el).fontSize !== "13px") bad.push(`${el.tagName} "${el.textContent!.trim().slice(0, 30)}" ${getComputedStyle(el).fontSize}`);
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
    if ((await page.locator("[data-shell=top-bar] [data-icon]").count()) === 0) continue;
    await expect(page.locator("header:visible")).toHaveCount(1);
    expect((await page.locator("[data-shell=top-bar]").boundingBox())!.height).toBe(49); // 48 + border
  }
});
