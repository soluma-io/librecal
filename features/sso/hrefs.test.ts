import { describe, expect, it } from "vitest";
import { parseSsoSheet, SSO_SHEET_NEW, ssoHref, ssoProviderSheet } from "./hrefs";

describe("SSO sheet links", () => {
  it("adds and removes the sheet on the hosting page's address", () => {
    expect(ssoHref("/settings/access", SSO_SHEET_NEW)).toBe("/settings/access?sheet=sso-new");
    expect(ssoHref("/settings/access?bq=x", ssoProviderSheet("saml-0123456789ab"))).toBe("/settings/access?bq=x&sheet=sso%3Asaml-0123456789ab");
    expect(ssoHref("/settings/access?sheet=sso-new")).toBe("/settings/access");
  });

  it("reads which sheet is open", () => {
    expect(parseSsoSheet("sso-new")).toEqual({ kind: "new" });
    expect(parseSsoSheet("sso:saml-0123456789ab")).toEqual({ kind: "provider", providerId: "saml-0123456789ab" });
    expect(parseSsoSheet("new")).toBeNull();
    expect(parseSsoSheet(undefined)).toBeNull();
  });
});
