import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db/client";
import { type ActionState, fieldErrors } from "@/lib/actions";
import { webhook } from "@/db/schema";
import type { Cipher } from "@/lib/crypto/encryption";
import { type CustomHeaders, customHeadersSchema } from "../headers";
import { checkPayloadTemplate } from "../template";
import { WebhookError } from "./errors";
import { findIn, inScope, type WebhookScope } from "./scoped";

/**
 * Per-subscription delivery options (API-014): custom request headers (stored sealed, since the
 * values are usually API keys) and an optional payload template. Header values are never read
 * back to a page; only the names are (`headerNamesIn`).
 */

export const deliveryOptionsSchema = z.object({
  headers: customHeadersSchema.nullable(),
  payloadTemplate: z
    .string()
    .nullable()
    .transform((t) => (t === null || t.trim() === "" ? null : t))
    .superRefine((t, ctx) => {
      if (t === null) return;
      const checked = checkPayloadTemplate(t);
      if (!checked.ok) ctx.addIssue({ code: "custom", message: checked.message });
    }),
});

export type DeliveryOptionsInput = z.input<typeof deliveryOptionsSchema>;

export const sealHeaders = (cipher: Cipher, webhookId: string, headers: CustomHeaders): string => cipher.encrypt(JSON.stringify(headers), webhookId);

/** The stored headers, or `{}` when none are set. */
export function openHeaders(cipher: Cipher, webhookId: string, sealed: string | null): Record<string, string> {
  if (!sealed) return {};
  return customHeadersSchema.parse(JSON.parse(cipher.decrypt(sealed, webhookId)));
}

/** Validates and replaces both options. `null` (or an empty set) clears one. A foreign id is NOT_FOUND. */
export async function setDeliveryOptionsIn(db: Database, cipher: Cipher, scope: WebhookScope, id: string, input: DeliveryOptionsInput): Promise<void> {
  const data = deliveryOptionsSchema.parse(input);
  const headers = data.headers && Object.keys(data.headers).length > 0 ? data.headers : null;
  const updated = await db
    .update(webhook)
    .set({ customHeadersSealed: headers ? sealHeaders(cipher, id, headers) : null, payloadTemplate: data.payloadTemplate })
    .where(and(eq(webhook.id, id), inScope(scope)))
    .returning({ id: webhook.id });
  if (updated.length === 0) throw new WebhookError("NOT_FOUND");
}

/** Header names only, in the order they were saved. */
export async function headerNamesIn(db: Database, cipher: Cipher, scope: WebhookScope, id: string): Promise<string[]> {
  const row = await findIn(db, scope, id);
  if (!row) throw new WebhookError("NOT_FOUND");
  return Object.keys(openHeaders(cipher, id, row.customHeadersSealed));
}

/** Form input of the options panel: parallel `headerName`/`headerValue` fields and a template textarea. */
export function optionsFromForm(formData: FormData): DeliveryOptionsInput {
  const names = formData.getAll("headerName").map(String);
  const values = formData.getAll("headerValue").map(String);
  const headers: Record<string, string> = {};
  names.forEach((name, i) => {
    if (name.trim()) headers[name.trim()] = values[i] ?? "";
  });
  return { headers: Object.keys(headers).length ? headers : null, payloadTemplate: String(formData.get("payloadTemplate") ?? "") || null };
}

/** Action state for a validation failure of the options, or null for any other error. */
export function optionsErrorState(error: unknown): ActionState | null {
  if (!(error instanceof z.ZodError)) return null;
  return { status: "error", message: error.issues[0]?.message ?? "Check the headers and template.", fieldErrors: fieldErrors(error) };
}
