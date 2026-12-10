import { describe, expect, it } from "vitest";
import { ORG_CLAIM, ORG_CLAIM_SCOPE, orgClaimMatches } from "@/lib/auth/oidc";
import { oidcProviderKey, type OrganizationOidcProvider, scopesFor } from "./oidc-provider";

describe("scopesFor", () => {
  it("always asks for openid", () => {
    expect(scopesFor([], null)).toEqual(["openid"]);
    expect(scopesFor(["email", "profile"], null)).toEqual(["email", "profile", "openid"]);
  });

  it("asks for the organization claim and Zitadel's organization scope when the organization is checked", () => {
    expect(scopesFor(["openid", "email"], "123")).toEqual(["openid", "email", ORG_CLAIM_SCOPE, "urn:zitadel:iam:org:id:123"]);
  });
});

describe("orgClaimMatches", () => {
  it("admits anyone when no organization is required", () => {
    expect(orgClaimMatches({}, null)).toBe(true);
  });

  it("admits only the required organization's people", () => {
    expect(orgClaimMatches({ [ORG_CLAIM]: "123" }, "123")).toBe(true);
    expect(orgClaimMatches({ [ORG_CLAIM]: "456" }, "123")).toBe(false);
    expect(orgClaimMatches({}, "123")).toBe(false);
    expect(orgClaimMatches({ [ORG_CLAIM]: 123 }, "123")).toBe(false);
    expect(orgClaimMatches({ [ORG_CLAIM]: ["123"] }, "123")).toBe(false);
  });
});

describe("oidcProviderKey", () => {
  const provider: OrganizationOidcProvider = {
    issuer: "https://id.example",
    clientId: "c",
    clientSecret: "secret-one",
    name: "ID",
    scopes: ["openid"],
    requiredOrgClaim: null,
    locked: false,
    source: "organization",
  };

  it("changes with the secret, without holding it", () => {
    const key = oidcProviderKey(provider);
    expect(key).not.toContain("secret-one");
    expect(oidcProviderKey({ ...provider, clientSecret: "secret-two" })).not.toBe(key);
    expect(oidcProviderKey(null)).toBe("none");
  });
});
