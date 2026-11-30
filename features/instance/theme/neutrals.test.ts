import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { NeutralBase } from "@/db/schema";
import { contrastRatio, relativeLuminance, TEXT_CONTRAST, UI_CONTRAST } from "./contrast";
import { textShade } from "./css";
import { ACCENT_TEXT, customizesNeutrals, NEUTRAL_BASES, neutralTokens, type Scheme, SCHEMES, unreadableSurfaces } from "./neutrals";

/** The custom properties of one rule in app/globals.css, by the rule's selector. */
function globalsTokens(selector: string): Record<string, string> {
  const css = readFileSync(fileURLToPath(new URL("../../../app/globals.css", import.meta.url)), "utf8");
  const body = css.split(`${selector} {`)[1].split("}")[0];
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

describe("neutral bases", () => {
  it("leave the built-in slate look of app/globals.css as it is", () => {
    for (const [scheme, selector] of [["light", ":root,\n.light"], ["dark", ".dark"]] as const) {
      const css = globalsTokens(selector);
      expect(neutralTokens({}, scheme)).toEqual({
        background: css.background,
        card: css.card,
        muted: css.muted,
        border: css.border,
        input: css.input,
        foreground: css.foreground,
        mutedForeground: css["muted-foreground"],
        primary: css.primary,
      });
      expect(ACCENT_TEXT[scheme]).toEqual({ destructive: css.destructive, success: css.success, highlightText: css["highlight-text"] });
      // The tokens the stylesheet fills from these: popovers are cards, secondary and accent are muted.
      expect([css.popover, css.secondary, css.accent]).toEqual([css.card, css.muted, css.muted]);
    }
  });

  it("use their Tailwind scale", () => {
    expect(neutralTokens({ neutral: "stone" }, "light")).toMatchObject({ background: "#fafaf9", card: "#ffffff", muted: "#f5f5f4", border: "#e7e5e4", foreground: "#1c1917" });
    expect(neutralTokens({ neutral: "zinc" }, "dark")).toMatchObject({ background: "#09090b", card: "#18181b", muted: "#27272a", foreground: "#e4e4e7", primary: "#fafafa" });
  });

  it("all keep text, muted text and buttons readable", () => {
    for (const neutral of NEUTRAL_BASES) {
      for (const scheme of SCHEMES) {
        const n = neutralTokens({ neutral }, scheme);
        expect(unreadableSurfaces(n, scheme), `${neutral} ${scheme}`).toEqual([]);
        for (const surface of [n.background, n.card, n.muted]) expect(contrastRatio(n.mutedForeground, surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        for (const surface of [n.background, n.card]) expect(contrastRatio(n.primary, surface)).toBeGreaterThanOrEqual(UI_CONTRAST);
      }
    }
  });

  it("change the stylesheet only when a base other than slate or a surface color is set", () => {
    expect(SCHEMES.map((s) => customizesNeutrals({}, s))).toEqual([false, false]);
    expect(SCHEMES.map((s) => customizesNeutrals({ neutral: "slate" }, s))).toEqual([false, false]);
    expect(SCHEMES.map((s) => customizesNeutrals({ neutral: "stone" }, s))).toEqual([true, true]);
    expect(SCHEMES.map((s) => customizesNeutrals({ dark: { background: "#202125" } }, s))).toEqual([false, true]);
    expect(SCHEMES.map((s) => customizesNeutrals({ neutral: "plaid" as NeutralBase, light: { surface: "white" } }, s))).toEqual([false, false]);
  });
});

describe("custom surfaces", () => {
  it("keep white cards on a custom light page and derive the rest between page and text", () => {
    const n = neutralTokens({ neutral: "stone", light: { background: "#FFFDF8" } }, "light");
    expect(n).toMatchObject({ background: "#fffdf8", card: "#ffffff", foreground: "#1c1917" });
    // Muted areas and borders are darker than both surfaces, so they show on either.
    for (const token of [n.muted, n.border, n.input]) {
      expect(relativeLuminance(token)).toBeLessThan(relativeLuminance(n.background));
    }
    expect(relativeLuminance(n.input)).toBeLessThan(relativeLuminance(n.border));
  });

  it("lift cards a little above a custom dark page", () => {
    const n = neutralTokens({ dark: { background: "#202125" } }, "dark");
    expect(n.background).toBe("#202125");
    expect(relativeLuminance(n.card)).toBeGreaterThan(relativeLuminance(n.background));
    expect(contrastRatio(n.card, n.background)).toBeLessThan(1.2);
  });

  it("use an exact surface color when one is given", () => {
    expect(neutralTokens({ light: { background: "#fffdf8", surface: "#f6f0e6" } }, "light")).toMatchObject({ background: "#fffdf8", card: "#f6f0e6" });
    expect(neutralTokens({ dark: { surface: "#2a2b2f" } }, "dark")).toMatchObject({ background: "#0b0f17", card: "#2a2b2f" });
  });

  it("ignore anything that is not #rrggbb", () => {
    expect(neutralTokens({ light: { background: "red", surface: "#fff" } }, "light")).toEqual(neutralTokens({}, "light"));
  });

  it("flag a page or surface the text can't be read on", () => {
    expect(unreadableSurfaces(neutralTokens({ light: { background: "#3f3f46" } }, "light"), "light")).toContain("background");
    expect(unreadableSurfaces(neutralTokens({ dark: { surface: "#d4d4d8" } }, "dark"), "dark")).toEqual(["card"]);
    // A red error message needs a darker dark page than body text does.
    expect(unreadableSurfaces(neutralTokens({ dark: { background: "#4b5563" } }, "dark"), "dark")).toContain("background");
  });

  it("whenever they pass the check, derive readable muted text, links and buttons", () => {
    // Mostly light colors for light mode and dark ones for dark mode, so most samples are valid.
    const channel = (scheme: Scheme) => (scheme === "light" ? fc.integer({ min: 150, max: 255 }) : fc.integer({ min: 0, max: 100 }));
    const color = (scheme: Scheme) => fc.tuple(channel(scheme), channel(scheme), channel(scheme)).map((rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`);
    const input = fc.constantFrom(...SCHEMES).chain((scheme) => fc.tuple(fc.constant(scheme), color(scheme), fc.option(color(scheme), { nil: undefined })));
    fc.assert(
      fc.property(fc.constantFrom(...NEUTRAL_BASES), input, (neutral, [scheme, background, surface]) => {
        const palette = { background, surface };
        const n = neutralTokens(scheme === "light" ? { neutral, light: palette } : { neutral, dark: palette }, scheme);
        fc.pre(unreadableSurfaces(n, scheme).length === 0);
        for (const s of [n.background, n.card, n.muted]) {
          expect(contrastRatio(n.foreground, s)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
          expect(contrastRatio(n.mutedForeground, s)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        }
        const link = textShade(ACCENT_TEXT[scheme].highlightText, n.background, n.card);
        for (const s of [n.background, n.card]) {
          expect(contrastRatio(link, s)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
          expect(contrastRatio(n.primary, s)).toBeGreaterThanOrEqual(UI_CONTRAST);
        }
      }),
    );
  });
});
