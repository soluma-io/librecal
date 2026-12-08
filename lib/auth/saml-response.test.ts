import { DEFAULT_MAX_SAML_RESPONSE_SIZE } from "@better-auth/sso";
import { describe, expect, it } from "vitest";
import { createTestIdp } from "@/tests/integration/fakes/saml-idp";
import { isUnsolicitedSamlResponse } from "./saml-response";

const idp = createTestIdp();
const sp = { entityId: "https://meetpad.example/sp", acsUrl: "https://meetpad.example/api/auth/sso/saml2/sp/acs/saml-000000000001" };
const person = { nameId: "grace@example.com", email: "grace@example.com" };
const b64 = (xml: string) => Buffer.from(xml, "utf8").toString("base64");

describe("isUnsolicitedSamlResponse (ADR-0020)", () => {
  it("tells a response to our request from one nobody asked for", () => {
    expect(isUnsolicitedSamlResponse(idp.respond(person, sp, { inResponseTo: "_request-1" }).samlResponse)).toBe(false);
    expect(isUnsolicitedSamlResponse(idp.respond(person, sp, { inResponseTo: null }).samlResponse)).toBe(true);
  });

  it("reads InResponseTo on the Response only, as the plugin does", () => {
    const solicited = Buffer.from(idp.respond(person, sp, { inResponseTo: "_request-1" }).samlResponse, "base64").toString("utf8");
    // An InResponseTo on the subject confirmation alone doesn't make a response solicited.
    const moved = solicited.replace(/(<samlp:Response[^>]*?) InResponseTo="[^"]*"/, "$1");
    expect(moved).not.toBe(solicited);
    expect(isUnsolicitedSamlResponse(b64(moved))).toBe(true);
    expect(isUnsolicitedSamlResponse(b64(solicited.replace(/(<samlp:Response[^>]*? InResponseTo=)"[^"]*"/, '$1""')))).toBe(true);
  });

  it("doesn't read a response over the plugin's size limit: it counts as unsolicited", () => {
    const solicited = idp.respond(person, sp, { inResponseTo: "_request-1" }).samlResponse;
    expect(isUnsolicitedSamlResponse(solicited + " ".repeat(DEFAULT_MAX_SAML_RESPONSE_SIZE))).toBe(true);
  });

  it("counts anything it can't read as unsolicited", () => {
    for (const value of [undefined, "", 42, "not base64 at all", b64("<not-saml/>"), b64("<<<")]) {
      expect(isUnsolicitedSamlResponse(value)).toBe(true);
    }
  });
});
