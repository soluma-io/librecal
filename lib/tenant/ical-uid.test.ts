import { afterEach, describe, expect, it, vi } from "vitest";
import { icalUidDomain, serverIcalUidDomain } from "./ical-uid";

afterEach(() => vi.unstubAllEnvs());

describe("icalUidDomain", () => {
  it("is APP_URL's host unless ICAL_UID_DOMAIN names one", () => {
    expect(icalUidDomain({ APP_URL: "https://cal.example.com:8443" })).toBe("cal.example.com");
    expect(icalUidDomain({ APP_URL: "https://cal.example.com", ICAL_UID_DOMAIN: "uid.example.org" })).toBe("uid.example.org");
  });

  it("reads the server's environment, not the organization's link base", () => {
    vi.stubEnv("APP_URL", "https://cal.example.com");
    vi.stubEnv("ICAL_UID_DOMAIN", "");
    expect(serverIcalUidDomain("https://acme.example.org")).toBe("cal.example.com");
    vi.stubEnv("ICAL_UID_DOMAIN", "UID.example.net");
    expect(serverIcalUidDomain("https://acme.example.org")).toBe("uid.example.net");
  });

  it("falls back to the link base where the environment has no APP_URL", () => {
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("ICAL_UID_DOMAIN", "");
    expect(serverIcalUidDomain("https://acme.example.org")).toBe("acme.example.org");
  });
});
