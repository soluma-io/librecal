import { DEFAULT_MAX_SAML_RESPONSE_SIZE } from "@better-auth/sso";
import { Extractor } from "samlify";

/**
 * Reads a posted SAMLResponse the way the SSO plugin does (samlify's extractor on the decoded
 * document, ADR-0020), before the plugin runs. No signature is checked here: this only decides
 * whether the plugin may treat the response as solicited.
 */

/**
 * True when the response answers no request of ours: no `InResponseTo` on the Response element,
 * where the plugin looks for it. Anything that can't be read counts as unsolicited, so a provider
 * that doesn't allow IdP-initiated sign-in never lets the plugin decide on a document this
 * function couldn't read. A response over the plugin's size limit isn't decoded at all (the
 * plugin refuses it anyway), so its size costs nothing before the plugin's own check.
 */
export function isUnsolicitedSamlResponse(samlResponse: unknown): boolean {
  if (typeof samlResponse !== "string" || !samlResponse) return true;
  if (Buffer.byteLength(samlResponse, "utf8") > DEFAULT_MAX_SAML_RESPONSE_SIZE) return true;
  try {
    const xml = Buffer.from(samlResponse.replace(/\s+/g, ""), "base64").toString("utf8");
    // The plugin's own field (samlify's `loginResponseFields`): with several attributes the
    // extractor answers an object (with one, the bare value).
    const { response } = Extractor.extract(xml, [{ key: "response", localPath: ["Response"], attributes: ["ID", "IssueInstant", "Destination", "InResponseTo"] }]) as {
      response?: { inResponseTo?: unknown };
    };
    const inResponseTo = response?.inResponseTo;
    return typeof inResponseTo !== "string" || inResponseTo === "";
  } catch {
    return true;
  }
}
