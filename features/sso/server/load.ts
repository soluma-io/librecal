import "server-only";
import type { Database } from "@/db/client";
import { serviceProviderValues } from "@/lib/auth/saml";
import { parseSsoSheet } from "../hrefs";
import { listSsoProviders, newSamlProviderId, type SsoActor, type SsoProviderView } from "./service";

/** What the single sign-on section shows wherever it is placed. */
export type SsoSectionData = {
  providers: SsoProviderView[];
  /** OIDC_ONLY is set: SAML sign-in is refused, so the section says so. */
  oidcOnly: boolean;
  /** The open sheet: a provider, or a new one with the id it will be saved under. */
  sheet:
    | { kind: "new"; providerId: string; sp: SsoProviderView["sp"] }
    | { kind: "provider"; provider: SsoProviderView }
    | null;
};

/** Admins only (the service refuses anyone else). `sheet` is the page's `sheet` search parameter. */
export async function loadSsoSection(db: Database, admin: SsoActor, options: { appUrl: string; oidcOnly: boolean; sheet?: string }): Promise<SsoSectionData> {
  const providers = await listSsoProviders(db, admin, options.appUrl);
  const asked = parseSsoSheet(options.sheet);
  let sheet: SsoSectionData["sheet"] = null;
  if (asked?.kind === "new") {
    const providerId = newSamlProviderId();
    sheet = { kind: "new", providerId, sp: serviceProviderValues(options.appUrl, providerId) };
  } else if (asked?.kind === "provider") {
    const provider = providers.find((p) => p.providerId === asked.providerId);
    if (provider) sheet = { kind: "provider", provider };
  }
  return { providers, oidcOnly: options.oidcOnly, sheet };
}
