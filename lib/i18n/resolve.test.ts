import { describe, expect, it } from "vitest";
import { bookerLocaleTag, defaultLocale, matchLocale, negotiateLocale, parseAcceptLanguage, resolveLocale } from "./resolve";

describe("parseAcceptLanguage", () => {
  it("orders by q and drops q=0 and *", () => {
    expect(parseAcceptLanguage("fr;q=0.5, de-DE, en;q=0.8, *;q=0.1, it;q=0")).toEqual(["de-DE", "en", "fr"]);
  });
  it("keeps header order for equal q", () => expect(parseAcceptLanguage("de, en")).toEqual(["de", "en"]));
  it("is empty for null, junk and empty", () => {
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage("")).toEqual([]);
    expect(parseAcceptLanguage(";;;")).toEqual([]);
  });
  it("caps at 20 tags", () => expect(parseAcceptLanguage(Array.from({ length: 50 }, () => "de").join(","))).toHaveLength(20));
});

describe("matchLocale", () => {
  it.each([["de", "de"], ["de-AT", "de"], ["DE-ch", "de"], ["en-US", "en"], ["en", "en"]])("%s → %s", (tag, want) => expect(matchLocale(tag)).toBe(want));
  it.each([["tr"], ["fr-FR"], [""], ["x!"], [null], [undefined]])("%s → null", (tag) => expect(matchLocale(tag)).toBeNull());
});

describe("negotiateLocale", () => {
  it("takes the first supported tag", () => expect(negotiateLocale("fr-FR, de;q=0.9, en;q=0.8")).toBe("de"));
  it("is null when nothing matches", () => expect(negotiateLocale("fr, it")).toBeNull());
});

describe("resolveLocale", () => {
  it("prefers ?lang", () => expect(resolveLocale({ param: "de", userLocale: "en", acceptLanguage: "en" })).toBe("de"));
  it("ignores an unsupported ?lang", () => expect(resolveLocale({ param: "xx", acceptLanguage: "de" })).toBe("de"));
  it("then the user's setting", () => expect(resolveLocale({ userLocale: "de", acceptLanguage: "en" })).toBe("de"));
  it("skips an unsupported stored setting (tr)", () => expect(resolveLocale({ userLocale: "tr", acceptLanguage: "de" })).toBe("de"));
  it("then Accept-Language", () => expect(resolveLocale({ acceptLanguage: "de-DE,en;q=0.5", instanceDefault: "en" })).toBe("de"));
  it("then the instance default", () => expect(resolveLocale({ acceptLanguage: "fr", instanceDefault: "de", envDefault: "en" })).toBe("de"));
  it("then the env default", () => expect(resolveLocale({ acceptLanguage: "fr", envDefault: "de" })).toBe("de"));
  it("then English", () => expect(resolveLocale({})).toBe("en"));
});

describe("defaultLocale", () => {
  it("DB wins, then env, then en", () => {
    expect(defaultLocale("de", "en")).toBe("de");
    expect(defaultLocale(null, "de")).toBe("de");
    expect(defaultLocale(null, "xx")).toBe("en");
  });
});

describe("bookerLocaleTag", () => {
  it("keeps the browser region when the language matches", () => expect(bookerLocaleTag("de", "de-AT")).toBe("de-AT"));
  it("uses the page language when it differs", () => expect(bookerLocaleTag("de", "en-US")).toBe("de"));
  it("falls back to the page language for junk", () => expect(bookerLocaleTag("en", "x!")).toBe("en"));
});
