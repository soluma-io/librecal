import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db/client";
import { smtpOverride } from "@/db/schema";
import type { Cipher } from "@/lib/crypto/encryption";
import { addressOf } from "@/lib/email/sender";

/**
 * An organization's own SMTP server (ADR-0023, Stage 4), set by the operator with `cli set-smtp`
 * on a server with several organizations. Its mail then goes out through that server, from its
 * own sender; without one it goes through the shared SMTP_* server. The settings are one sealed
 * JSON value bound to the organization: copied into another organization's row it does not open.
 */

export const SMTP_OVERRIDE_AAD = "smtp_override:settings";

const noLineBreaks = (value: string) => !/[\r\n]/.test(value);

export const smtpOverrideSchema = z.object({
  host: z.string().trim().min(1, "host is required").max(253).refine(noLineBreaks, "host can't contain line breaks"),
  port: z.coerce.number().int().min(1).max(65535),
  secure: z.boolean().default(false),
  user: z.string().trim().min(1).max(320).optional(),
  password: z.string().min(1).max(1024).optional(),
  /** `Name <address>` or a bare address. */
  from: z
    .string()
    .trim()
    .min(3)
    .max(320)
    .refine(noLineBreaks, "from can't contain line breaks")
    .refine((from) => z.email().safeParse(addressOf(from)).success, "from needs a valid email address"),
});

export type SmtpOverride = z.infer<typeof smtpOverrideSchema>;

/** Saves (or replaces) `organizationId`'s SMTP server. */
export async function saveSmtpOverride(db: Database, cipher: Cipher, organizationId: string, input: z.input<typeof smtpOverrideSchema>): Promise<SmtpOverride> {
  const settings = smtpOverrideSchema.parse(input);
  const settingsSealed = cipher.forOrganization(organizationId).encrypt(JSON.stringify(settings), SMTP_OVERRIDE_AAD);
  await db
    .insert(smtpOverride)
    .values({ organizationId, settingsSealed })
    .onConflictDoUpdate({ target: smtpOverride.organizationId, set: { settingsSealed, updatedAt: new Date() } });
  return settings;
}

/** Removes `organizationId`'s SMTP server; its mail goes through the shared one again. False when it had none. */
export async function removeSmtpOverride(db: Database, organizationId: string): Promise<boolean> {
  const removed = await db.delete(smtpOverride).where(eq(smtpOverride.organizationId, organizationId)).returning({ id: smtpOverride.organizationId });
  return removed.length > 0;
}

/** Opens a sealed override of `organizationId`. Throws when it doesn't open there or isn't valid. */
export function openSmtpOverride(cipher: Cipher, organizationId: string, sealed: string): SmtpOverride {
  return smtpOverrideSchema.parse(JSON.parse(cipher.forOrganization(organizationId).decrypt(sealed, SMTP_OVERRIDE_AAD)));
}

/** `organizationId`'s SMTP server, or null when it uses the shared one. Throws when the stored value doesn't open. */
export async function loadSmtpOverride(db: Database, cipher: Cipher, organizationId: string): Promise<SmtpOverride | null> {
  const [row] = await db.select({ sealed: smtpOverride.settingsSealed }).from(smtpOverride).where(eq(smtpOverride.organizationId, organizationId)).limit(1);
  return row ? openSmtpOverride(cipher, organizationId, row.sealed) : null;
}
