import { describe, expect, it } from "vitest";
import {
  domainCovers,
  domainsOverlap,
  emailDomain,
  isSamlSignIn,
  isSsoEndpointRefused,
  normalizeDomain,
  parseDomainList,
  SAML_ACS_PATH,
  samlAcsProviderId,
  serviceProviderValues,
} from "./saml";

describe("normalizeDomain (AUTH-007)", () => {
  it("lower-cases, trims and drops a leading @", () => {
    expect(normalizeDomain(" Example.COM ")).toBe("example.com");
    expect(normalizeDomain("@corp.example.org")).toBe("corp.example.org");
    expect(normalizeDomain("xn--bcher-kva.example")).toBe("xn--bcher-kva.example");
  });

  it("refuses anything that is not a plain host name with a dot", () => {
    for (const bad of ["", "localhost", "example", "https://example.com", "example.com/path", "a@b.com", "-a.com", "a-.com", "a..com", "exa mple.com", "*.example.com", `${"a".repeat(64)}.com`, "example.c"]) {
      expect({ bad, value: normalizeDomain(bad) }).toEqual({ bad, value: null });
    }
  });
});

describe("parseDomainList", () => {
  it("splits on commas, spaces and new lines, removing duplicates", () => {
    expect(parseDomainList("example.com, Corp.Example.com\nexample.com other.org")).toEqual({ ok: true, domains: ["example.com", "corp.example.com", "other.org"] });
  });

  it("names the first invalid entry", () => {
    expect(parseDomainList("example.com, nope")).toEqual({ ok: false, invalid: "nope" });
    expect(parseDomainList(" , ")).toEqual({ ok: true, domains: [] });
  });
});

describe("domain matching", () => {
  it("covers the domain itself and its subdomains, like the plugin's routing", () => {
    expect(domainCovers("example.com", "example.com")).toBe(true);
    expect(domainCovers("example.com", "eu.example.com")).toBe(true);
    expect(domainCovers("example.com", "badexample.com")).toBe(false);
    expect(domainCovers("eu.example.com", "example.com")).toBe(false);
  });

  it("finds overlapping claims in either direction", () => {
    expect(domainsOverlap("example.com", "eu.example.com")).toBe(true);
    expect(domainsOverlap("eu.example.com", "example.com")).toBe(true);
    expect(domainsOverlap("example.com", "example.org")).toBe(false);
  });

  it("reads an address's domain", () => {
    expect(emailDomain("Ada@Example.COM")).toBe("example.com");
    expect(emailDomain("no-at-sign")).toBeNull();
    expect(emailDomain("a@b@example.com")).toBeNull();
  });
});

describe("SAML endpoints", () => {
  it("recognises the assertion consumer service, where a SAML sign-in creates users and sessions", () => {
    expect(isSamlSignIn({ path: SAML_ACS_PATH, params: { providerId: "saml-abc" } })).toBe(true);
    expect(samlAcsProviderId({ path: SAML_ACS_PATH, params: { providerId: "saml-abc" } })).toBe("saml-abc");
    expect(isSamlSignIn({ path: "/callback/:id", params: { id: "oidc" } })).toBe(false);
    expect(isSamlSignIn(null)).toBe(false);
    expect(samlAcsProviderId({ path: "/sign-in/sso" })).toBeNull();
  });

  it("refuses the plugin's own provider management, OIDC-per-domain and logout endpoints", () => {
    for (const path of [
      "/sso/register",
      "/sso/update-provider",
      "/sso/delete-provider",
      "/sso/providers",
      "/sso/get-provider",
      "/sso/request-domain-verification",
      "/sso/verify-domain",
      "/sso/callback/:providerId",
      "/sso/callback",
      "/sso/saml2/sp/slo/:providerId",
      "/sso/saml2/logout/:providerId",
    ]) {
      expect({ path, refused: isSsoEndpointRefused(path) }).toEqual({ path, refused: true });
    }
    for (const path of ["/sign-in/sso", SAML_ACS_PATH, "/sso/saml2/sp/metadata", "/sign-in/email", undefined]) {
      expect({ path, refused: isSsoEndpointRefused(path) }).toEqual({ path, refused: false });
    }
  });

  it("gives the values an identity provider's admin enters", () => {
    expect(serviceProviderValues("https://cal.example.com", "saml-abc")).toEqual({
      entityId: "https://cal.example.com/api/auth/sso/saml2/sp/metadata?providerId=saml-abc",
      acsUrl: "https://cal.example.com/api/auth/sso/saml2/sp/acs/saml-abc",
      metadataUrl: "https://cal.example.com/api/auth/sso/saml2/sp/metadata?providerId=saml-abc",
    });
  });
});
