import { describe, expect, it } from "vitest";
import { providerInputSchema } from "../schemas";
import { readIdentityProvider } from "./idp-config";

const read = (metadataXml: string) =>
  readIdentityProvider(providerInputSchema.parse({ name: "IdP", domains: "example.com", source: "metadata", metadataXml }), "https://meetpad.example/sp");

describe("readIdentityProvider: metadata (ADR-0020)", () => {
  it("calls XML without an EntityDescriptor not metadata", () => {
    expect(read("<not-metadata/>")).toMatchObject({ ok: false, problem: { field: "metadataXml", message: "This is not SAML identity provider metadata" } });
    expect(read("plain text")).toMatchObject({ ok: false, problem: { message: "This is not SAML identity provider metadata" } });
  });
  it("names what a metadata document lacks", () => {
    const xml = '<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata"><md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"/></md:EntityDescriptor>';
    expect(read(xml)).toMatchObject({ ok: false, problem: { message: "The metadata has no entity ID" } });
  });
});
