import { z } from "zod";
import { CLIENT_ID, TENANT_ID } from "@/lib/integrations/delegation";

/**
 * Delegation credentials (INT-020): what an admin enters in Administration > Integrations >
 * Calendars. The key fields are write-only: they are sealed on the server and never sent back.
 */

export const DELEGATION_PROVIDERS = ["google", "microsoft"] as const;
export type DelegationProviderId = (typeof DELEGATION_PROVIDERS)[number];

const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const delegationDomain = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => v.replace(/^@/, ""))
  .pipe(z.string().regex(DOMAIN, "Enter a domain such as example.com"));

const googleKeyInput = z.object({
  provider: z.literal("google"),
  /** The service account's JSON key file, uploaded or pasted. */
  keyJson: z.string().trim().min(1, "Add the service account's JSON key").max(20_000, "This key file is too large"),
});

const microsoftKeyInput = z.object({
  provider: z.literal("microsoft"),
  tenantId: z.string().trim().regex(TENANT_ID, "Enter the directory (tenant) ID"),
  clientId: z.string().trim().regex(CLIENT_ID, "Enter the application (client) ID"),
  clientSecret: z.string().trim().min(1, "Enter the client secret").max(500, "This client secret is too long"),
});

export const delegationKeyInput = z.discriminatedUnion("provider", [googleKeyInput, microsoftKeyInput]);
export type DelegationKeyInput = z.infer<typeof delegationKeyInput>;

export const addDelegationSchema = z.discriminatedUnion("provider", [
  googleKeyInput.extend({ domain: delegationDomain }),
  microsoftKeyInput.extend({ domain: delegationDomain }),
]);
export type AddDelegationInput = z.input<typeof addDelegationSchema>;

/** Replace the key, turn it on or off; either or both. */
export const updateDelegationSchema = z
  .object({ key: delegationKeyInput.optional(), enabled: z.boolean().optional() })
  .refine((v) => v.key !== undefined || v.enabled !== undefined, { message: "Nothing to save" });
export type UpdateDelegationInput = z.input<typeof updateDelegationSchema>;

export const checkDelegationSchema = z.object({ email: z.string().trim().toLowerCase().email("Enter an email address in the domain") });

export const delegationIdSchema = z.string().min(1).max(64);
