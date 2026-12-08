import { z } from "zod";
import { parseDomainList } from "@/lib/auth/saml";

/**
 * A SAML identity provider as an admin enters it (AUTH-007): a name, the email domains it signs
 * in, and the identity provider either as its metadata XML or as entity ID, sign-in URL and
 * signing certificate. Messages stay English on the wire; `sso.server` translates them.
 */

export const PROVIDER_NAME_MAX = 100;
export const DOMAINS_MAX = 20;
/** The plugin refuses larger metadata too (`DEFAULT_MAX_SAML_METADATA_SIZE`). */
export const METADATA_MAX_LENGTH = 100 * 1024;
export const CERTIFICATE_MAX_LENGTH = 20_000;
export const ENTITY_ID_MAX = 1024;

export const IDP_SOURCES = ["metadata", "manual"] as const;
export type IdpSource = (typeof IDP_SOURCES)[number];

const httpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

export const providerInputSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(PROVIDER_NAME_MAX, "At most 100 characters"),
    domains: z.string().max(2000, "Too many domains"),
    source: z.enum(IDP_SOURCES),
    metadataXml: z.string().trim().max(METADATA_MAX_LENGTH, "The metadata is larger than 100 KB").default(""),
    entityId: z.string().trim().max(ENTITY_ID_MAX, "At most 1024 characters").default(""),
    ssoUrl: z.string().trim().max(2000, "At most 2000 characters").default(""),
    certificate: z.string().trim().max(CERTIFICATE_MAX_LENGTH, "The certificate is too long").default(""),
    /** Accept responses the identity provider sends unasked (sign-in started from its app list). */
    idpInitiated: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    const parsed = parseDomainList(value.domains);
    if (!parsed.ok) ctx.addIssue({ code: "custom", path: ["domains"], message: `Not a domain: ${parsed.invalid}` });
    else if (parsed.domains.length === 0) ctx.addIssue({ code: "custom", path: ["domains"], message: "Enter at least one email domain" });
    else if (parsed.domains.length > DOMAINS_MAX) ctx.addIssue({ code: "custom", path: ["domains"], message: "At most 20 domains" });
    if (value.source === "metadata") {
      if (!value.metadataXml) ctx.addIssue({ code: "custom", path: ["metadataXml"], message: "Paste the identity provider's metadata XML" });
      return;
    }
    if (!value.entityId) ctx.addIssue({ code: "custom", path: ["entityId"], message: "Entity ID is required" });
    if (!httpUrl(value.ssoUrl)) ctx.addIssue({ code: "custom", path: ["ssoUrl"], message: "Enter the sign-in URL (https://…)" });
    if (!value.certificate) ctx.addIssue({ code: "custom", path: ["certificate"], message: "Paste the signing certificate" });
  })
  .transform((value) => {
    const parsed = parseDomainList(value.domains);
    return { ...value, domains: parsed.ok ? parsed.domains : [] };
  });

export type ProviderInput = z.infer<typeof providerInputSchema>;
/** What the form sends, before parsing. */
export type ProviderDraft = z.input<typeof providerInputSchema>;
