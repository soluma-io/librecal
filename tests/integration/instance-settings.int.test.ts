import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { organizationSettings, user } from "@/db/schema";
import { DEFAULT_SETTINGS } from "@/features/instance/defaults";
import { themeSchema } from "@/features/instance/schemas";
import { themeCss } from "@/features/instance/theme/css";
import {
  deleteAsset,
  getAsset,
  getInstanceSettings,
  loadInstanceSettings,
  putAsset,
  updateInstanceSettings,
} from "@/features/instance/server/service";
import { resetDatabase, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);
beforeEach(async () => {
  await resetDatabase(db);
  await db.insert(user).values({ id: "admin", name: "Ada", email: "ada@example.com", role: "admin" });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe("instance settings (ADM-011)", () => {
  it("returns the built-in defaults on a fresh instance", async () => {
    expect(await loadInstanceSettings(db)).toEqual(DEFAULT_SETTINGS);
  });

  it("stores the default language, and a fresh instance has none", async () => {
    expect((await loadInstanceSettings(db)).defaultLocale).toBeNull();
    await updateInstanceSettings(db, { defaultLocale: "de" }, "admin");
    expect((await loadInstanceSettings(db)).defaultLocale).toBe("de");
    await updateInstanceSettings(db, { defaultLocale: null }, "admin");
    expect((await loadInstanceSettings(db)).defaultLocale).toBeNull();
  });

  it("upserts the single row and merges partial saves", async () => {
    await updateInstanceSettings(db, { appName: "Acme Meet", hidePoweredBy: true }, "admin");
    await updateInstanceSettings(db, { theme: { light: { primary: "#1d4ed8" } }, radius: "1rem" }, "admin");
    const settings = await loadInstanceSettings(db);
    expect(settings).toMatchObject({ appName: "Acme Meet", hidePoweredBy: true, theme: { light: { primary: "#1d4ed8" } }, radius: "1rem" });
    const rows = await db.select().from(organizationSettings);
    expect(rows).toHaveLength(1);
    expect(rows[0].updatedBy).toBe("admin");
  });

  it("falls back to the default again when a field is cleared", async () => {
    await updateInstanceSettings(db, { landingHeadline: "Book us" }, "admin");
    await updateInstanceSettings(db, { landingHeadline: null }, "admin");
    expect((await loadInstanceSettings(db)).landingHeadline).toBe(DEFAULT_SETTINGS.landingHeadline);
  });

  it("allows only one settings row per organization", async () => {
    await updateInstanceSettings(db, { appName: "Acme Meet" }, "admin");
    await expect(db.execute(sql`INSERT INTO organization_settings (app_name) VALUES ('Other')`)).rejects.toThrow();
  });

  it("keeps the row when the admin who saved it is deleted", async () => {
    await updateInstanceSettings(db, { appName: "Acme Meet" }, "admin");
    await db.delete(user);
    expect((await loadInstanceSettings(db)).appName).toBe("Acme Meet");
  });

  it("reflects saves in the cached reader at once", async () => {
    await getInstanceSettings(db);
    await updateInstanceSettings(db, { appName: "Cached Co" }, "admin");
    expect((await getInstanceSettings(db)).appName).toBe("Cached Co");
  });

  it("stores a neutral base and surface colors, and keeps themes saved before them as they were", async () => {
    // A theme from before neutral bases: only primary and highlight, no neutral tokens in the stylesheet.
    await updateInstanceSettings(db, { theme: { light: { primary: "#1d4ed8" } } }, "admin");
    const before = await loadInstanceSettings(db);
    expect(themeCss(before.theme, before.radius)).not.toContain("--background");

    const input = themeSchema.parse({
      neutral: "stone",
      lightBackground: "#fffdf8",
      lightSidebar: "#f6f0e6",
      lightPrimary: "#1d4ed8",
      darkBackground: "#202125",
      darkSidebar: "#1a1b1e",
      defaultTheme: "system",
    });
    await updateInstanceSettings(db, input, "admin");
    const settings = await loadInstanceSettings(db);
    expect(settings.theme).toEqual({
      neutral: "stone",
      light: { primary: "#1d4ed8", background: "#fffdf8", sidebar: "#f6f0e6" },
      dark: { background: "#202125", sidebar: "#1a1b1e" },
    });
    const css = themeCss(settings.theme, settings.radius);
    expect(css).toContain("--background:#fffdf8");
    expect(css).toContain("--background:#202125");
    expect(css).toContain("--primary:#1d4ed8");
    expect(css).toContain("--sidebar:#f6f0e6");
    expect(css).toContain("--sidebar:#1a1b1e");
  });
});

describe("instance assets", () => {
  it("stores bytes, exposes their hash in the settings and deletes them", async () => {
    const sha = await putAsset(db, "favicon", PNG, "image/png");
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
    const asset = await getAsset(db, "favicon");
    expect(asset?.mimeType).toBe("image/png");
    expect(new Uint8Array(asset!.bytes)).toEqual(PNG);
    expect((await loadInstanceSettings(db)).assets.favicon).toEqual({ sha256: sha, mimeType: "image/png" });

    await deleteAsset(db, "favicon");
    expect(await getAsset(db, "favicon")).toBeNull();
    expect((await loadInstanceSettings(db)).assets).toEqual({});
  });

  it("replaces an existing asset of the same kind", async () => {
    await putAsset(db, "logo", PNG, "image/png");
    const svg = new TextEncoder().encode("<svg/>");
    await putAsset(db, "logo", svg, "image/svg+xml");
    expect((await getAsset(db, "logo"))?.mimeType).toBe("image/svg+xml");
  });
});
