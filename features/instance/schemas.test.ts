import { describe, expect, it } from "vitest";
import { accessSchema, brandingSchema, defaultsSchema, emailSchema, homePageSchema, platformSchema, securitySchema, themeSchema } from "./schemas";

describe("brandingSchema", () => {
  it("parses form data with checkboxes and blank optional text", () => {
    expect(brandingSchema.parse({ appName: "  Acme Meet ", description: "", hidePoweredBy: "on" })).toEqual({
      appName: "Acme Meet",
      description: null,
      hidePoweredBy: true,
      hideSourceLink: false,
    });
  });

  it("requires a single-line app name", () => {
    expect(brandingSchema.safeParse({ appName: "  " }).success).toBe(false);
    expect(brandingSchema.safeParse({ appName: "Acme\nBcc: x@evil.test" }).success).toBe(false);
  });
});

describe("themeSchema", () => {
  it("builds the stored palette from the filled fields only", () => {
    expect(themeSchema.parse({ lightPrimary: "#1D4ED8", darkHighlight: "#a5b4fc", radius: "1rem", defaultTheme: "dark" })).toEqual({
      theme: { light: { primary: "#1d4ed8" }, dark: { highlight: "#a5b4fc" } },
      radius: "1rem",
      defaultTheme: "dark",
    });
  });

  it("stores nothing when every color is blank", () => {
    expect(themeSchema.parse({ lightPrimary: "", radius: "default", defaultTheme: "system" })).toEqual({
      theme: {},
      radius: null,
      defaultTheme: "system",
    });
  });

  it("rejects colors that vanish into the background", () => {
    const result = themeSchema.safeParse({ lightPrimary: "#f5f5f5", darkPrimary: "#111111", defaultTheme: "system" });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0]).toSorted()).toEqual(["darkPrimary", "lightPrimary"]);
  });

  it("rejects anything that is not #rrggbb and unknown radii", () => {
    expect(themeSchema.safeParse({ lightPrimary: "blue", defaultTheme: "system" }).success).toBe(false);
    expect(themeSchema.safeParse({ radius: "3px", defaultTheme: "system" }).success).toBe(false);
  });

  const issues = (input: Record<string, string>) =>
    themeSchema.safeParse({ defaultTheme: "system", ...input }).error?.issues.map((i) => [i.path[0], i.message]);

  it("stores the neutral base and surface colors with the palette", () => {
    expect(
      themeSchema.parse({ neutral: "stone", lightBackground: "#FFFDF8", darkBackground: "#202125", darkSurface: "#2a2b2f", defaultTheme: "system" }).theme,
    ).toEqual({ neutral: "stone", light: { background: "#fffdf8" }, dark: { background: "#202125", surface: "#2a2b2f" } });
    expect(themeSchema.parse({ neutral: "default", lightBackground: "", defaultTheme: "system" }).theme).toEqual({});
    expect(themeSchema.safeParse({ neutral: "plaid", defaultTheme: "system" }).success).toBe(false);
  });

  it("rejects a background or surface the text can't be read on", () => {
    const unreadable = "Too close to the text colors (needs 4.5:1 contrast)";
    expect(issues({ lightBackground: "#52525b" })).toEqual([["lightBackground", unreadable]]);
    expect(issues({ darkBackground: "#202125", darkSurface: "#d4d4d8" })).toEqual([["darkSurface", unreadable]]);
    // Without a surface color, dark cards follow the background, so the error lands there once.
    expect(issues({ darkBackground: "#4b5563" })).toEqual([["darkBackground", unreadable]]);
  });

  it("stores a sidebar color and checks text and buttons on it", () => {
    expect(themeSchema.parse({ lightBackground: "#fffdf8", lightSidebar: "#F6F0E6", darkSidebar: "#1a1b1e", defaultTheme: "system" }).theme).toEqual({
      light: { background: "#fffdf8", sidebar: "#f6f0e6" },
      dark: { sidebar: "#1a1b1e" },
    });
    expect(issues({ lightSidebar: "#52525b" })).toEqual([["lightSidebar", "Too close to the text colors (needs 4.5:1 contrast)"]]);
    expect(issues({ lightSidebar: "#e7e5e4", lightPrimary: "#ef4444" })).toEqual([["lightPrimary", "Too close to the light sidebar (needs 3:1 contrast)"]]);
  });

  it("checks buttons against the custom page and cards", () => {
    expect(issues({ darkBackground: "#202125", darkPrimary: "#3f3f46" })).toEqual([["darkPrimary", "Too close to the dark background (needs 3:1 contrast)"]]);
    expect(issues({ lightBackground: "#ffffff", lightSurface: "#e5e5e5", lightPrimary: "#ef4444" })).toEqual([
      ["lightPrimary", "Too close to the light surface (needs 3:1 contrast)"],
    ]);
    expect(themeSchema.safeParse({ defaultTheme: "system", lightBackground: "#fffdf8", lightPrimary: "#202125" }).success).toBe(true);
  });
});

describe("emailSchema", () => {
  it("accepts a dark button color and rejects a pale one", () => {
    expect(emailSchema.parse({ emailButtonColor: "#1d4ed8", emailFooterText: "" })).toEqual({
      emailButtonColor: "#1d4ed8",
      emailFooterText: null,
    });
    expect(emailSchema.safeParse({ emailButtonColor: "#fef9c3" }).success).toBe(false);
  });
});

describe("platformSchema", () => {
  it("maps 'env' to null and parses optional defaults", () => {
    expect(
      platformSchema.parse({ signupMode: "env", defaultTimeZone: "Europe/Istanbul", defaultWeekStart: "1", defaultTimeFormat: "", oauthGoogleHidden: "on" }),
    ).toMatchObject({ signupMode: null, defaultTimeZone: "Europe/Istanbul", defaultWeekStart: 1, defaultTimeFormat: null, oauthGoogleHidden: true, oauthMicrosoftHidden: false });
  });

  it("maps the default language: 'default' to null, a supported code kept, others rejected", () => {
    expect(platformSchema.parse({ signupMode: "open", defaultLocale: "default" }).defaultLocale).toBeNull();
    expect(platformSchema.parse({ signupMode: "open" }).defaultLocale).toBeNull();
    expect(platformSchema.parse({ signupMode: "open", defaultLocale: "de" }).defaultLocale).toBe("de");
    expect(platformSchema.safeParse({ signupMode: "open", defaultLocale: "tr" }).success).toBe(false);
  });

  it("rejects unknown time zones and week starts", () => {
    expect(platformSchema.safeParse({ signupMode: "open", defaultTimeZone: "Mars/Base" }).success).toBe(false);
    expect(platformSchema.safeParse({ signupMode: "open", defaultWeekStart: "3" }).success).toBe(false);
  });
});

describe("homePageSchema, accessSchema and defaultsSchema", () => {
  it("each holds only its own fields, so saving one never blanks another", () => {
    const home = homePageSchema.parse({ landingHeadline: "Book us", loginMessage: "", signupMode: "open", oauthGoogleHidden: "on" });
    expect(home).toEqual({ landingHeadline: "Book us", landingBody: null, loginMessage: null });
    const access = accessSchema.parse({ signupMode: "invite_only", landingHeadline: "ignored", defaultWeekStart: "0" });
    expect(Object.entries(access).filter(([, v]) => v !== undefined).map(([k]) => k).sort()).toEqual(["oauthGoogleHidden", "oauthMicrosoftHidden", "signupMode"]);
    expect(access).toMatchObject({ signupMode: "invite_only", oauthGoogleHidden: false });
    const defaults = defaultsSchema.parse({ defaultLocale: "de", defaultWeekStart: "0", signupMode: "open", oauthGoogleHidden: "on" });
    expect(Object.keys(defaults).sort()).toEqual(["defaultLocale", "defaultTimeFormat", "defaultTimeZone", "defaultWeekStart"]);
    expect(defaults).toMatchObject({ defaultLocale: "de", defaultWeekStart: 0 });
  });

  it("reads the server-variable settings of Access: env is null, a field left out is unchanged", () => {
    const base = { signupMode: "env" };
    expect(accessSchema.parse({ ...base, captcha: "env", oidcOnly: "env", embedAllowedOrigins: "" })).toMatchObject({
      signupMode: null,
      captcha: null,
      oidcOnly: null,
      embedAllowedOrigins: null,
    });
    expect(accessSchema.parse({ ...base, captcha: "altcha", oidcOnly: "on", embedAllowedOrigins: " https://a.example  https://*.b.example " })).toMatchObject({
      captcha: "altcha",
      oidcOnly: true,
      embedAllowedOrigins: "https://a.example  https://*.b.example",
    });
    expect(accessSchema.parse({ ...base, oidcOnly: "off", embedAllowedOrigins: "none" })).toMatchObject({ oidcOnly: false, embedAllowedOrigins: "none" });
    const without = accessSchema.parse(base);
    expect([without.captcha, without.oidcOnly, without.embedAllowedOrigins]).toEqual([undefined, undefined, undefined]);
    expect(accessSchema.safeParse({ ...base, captcha: "recaptcha" }).success).toBe(false);
    expect(accessSchema.safeParse({ ...base, oidcOnly: "true" }).success).toBe(false);
  });

  it("refuses an embed allow-list the proxy could not use", () => {
    const result = accessSchema.safeParse({ signupMode: "env", embedAllowedOrigins: "https://a.example; script-src *" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ path: ["embedAllowedOrigins"], message: "Use origins like https://example.com, separated by spaces" });
    expect(accessSchema.safeParse({ signupMode: "env", embedAllowedOrigins: "https://a.example/path" }).success).toBe(false);
  });

  it("keeps the platform rules", () => {
    expect(homePageSchema.safeParse({ landingHeadline: "x".repeat(121) }).success).toBe(false);
    expect(defaultsSchema.safeParse({ defaultTimeZone: "Mars/Base" }).success).toBe(false);
    expect(accessSchema.safeParse({}).success).toBe(false);
  });
});

describe("securitySchema", () => {
  it("holds only the two-factor requirement, off unless the switch is on", () => {
    expect(securitySchema.parse({ requireTwoFactor: "on", signupMode: "open" })).toEqual({ requireTwoFactor: true });
    expect(securitySchema.parse({})).toEqual({ requireTwoFactor: false });
  });
});
