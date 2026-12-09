import { expect, type Locator, test } from "@playwright/test";
import { createEventType, signUpVerified } from "./helpers";

// Reads the outline once the focus transition has finished: mid-transition the width is still
// growing, so an early read is flaky under load.
const outline = (l: Locator) =>
  l.evaluate(async (el) => {
    // getAnimations() flushes pending style, so the focus transition is already listed.
    await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined)));
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: s.outlineWidth };
  });

test("keyboard focus shows a 2 px solid outline on a button and a switch, and a field its one ring, the border", async ({ page }) => {
  await signUpVerified(page, "Fay Focus", "focus");
  await createEventType(page, "Focus check");
  await page.goto("/event-types");
  await page.keyboard.press("Tab"); // the next programmatic focus counts as keyboard focus
  for (const control of [
    page.locator("[data-shell=top-bar] [data-primary-action]"),
    page.getByRole("switch", { name: "Focus check can be booked" }),
    page.getByRole("button", { name: "More actions for Focus check" }),
  ]) {
    await control.focus();
    expect(await outline(control)).toEqual({ style: "solid", width: "2px" });
  }
  await page.goto("/settings");
  await page.keyboard.press("Tab");
  // A field's focus is its foreground border (ui-shell §7), never an outline around it as well.
  const field = page.getByLabel("Username");
  const before = await field.evaluate((el) => getComputedStyle(el).borderTopColor);
  await field.focus();
  expect((await outline(field)).style).toBe("none");
  expect(await field.evaluate((el) => getComputedStyle(el).borderTopColor)).not.toBe(before);
});
