"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { getDb } from "@/db/client";
import { type ActionState, parsePayload } from "@/lib/actions";
import { requireAdminAction } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { organizationSignInUrl } from "@/lib/tenant/origin";
import { logger } from "@/lib/logger";
import { clientIp } from "@/lib/security/public-limits";
import { providerInputSchema } from "../schemas";
import { addSsoProvider, removeSsoProvider, SAML_PROVIDER_ID, SsoError, type SsoActor, updateSsoProvider } from "./service";

/**
 * Single sign-on providers (AUTH-007): add, change, remove. Admins only: authenticate, validate,
 * then the service authorizes again and writes the audit event with the change.
 */

export type SsoActionState = ActionState & { providerId?: string };

const FORBIDDEN: SsoActionState = { status: "error", message: "Only instance administrators can change single sign-on." };
const INVALID: SsoActionState = { status: "error", message: "Invalid request." };

const providerIdSchema = z.string().regex(SAML_PROVIDER_ID);
/** `isNew`: the sheet's id was made for a provider not saved yet (see `newSamlProviderId`). */
const saveInput = providerInputSchema.and(z.object({ providerId: providerIdSchema, isNew: z.boolean() }));

const refresh = () => {
  revalidatePath("/settings/access", "layout");
  revalidatePath("/login");
};

async function requestMeta(): Promise<{ ip: string; userAgent: string | null }> {
  const h = await headers();
  return { ip: clientIp(h), userAgent: h.get("user-agent") };
}

const actorOf = (admin: { id: string; role?: string | null; name?: string | null; email?: string | null }): SsoActor => ({
  id: admin.id,
  role: admin.role ?? "user",
  name: admin.name,
  email: admin.email,
});

function failure(error: unknown): SsoActionState {
  if (!(error instanceof SsoError)) throw error;
  if (error.code === "FORBIDDEN") return FORBIDDEN;
  return { status: "error", message: error.message, ...(error.field && { fieldErrors: { [error.field]: error.message } }) };
}

export async function saveSsoProviderAction(_prev: SsoActionState, formData: FormData): Promise<SsoActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = parsePayload(formData, saveInput);
  if (!parsed.ok) return parsed.state;
  const { providerId, isNew, ...input } = parsed.data;
  // SAML's ACS and metadata URLs are on the organization's sign-in host (ADR-0023), never a custom domain.
  const options = { appUrl: await organizationSignInUrl(), now: new Date(requestTime()), providerId, ...(await requestMeta()) };
  try {
    if (isNew) await addSsoProvider(getDb(), actorOf(admin), input, options);
    else await updateSsoProvider(getDb(), actorOf(admin), providerId, input, options);
    logger.info(isNew ? "sso.provider_added" : "sso.provider_updated", { providerId, actorId: admin.id });
    refresh();
    return { status: "success", providerId };
  } catch (error) {
    return failure(error);
  }
}

export async function removeSsoProviderAction(_prev: SsoActionState, formData: FormData): Promise<SsoActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = providerIdSchema.safeParse(formData.get("providerId"));
  if (!parsed.success) return INVALID;
  try {
    await removeSsoProvider(getDb(), actorOf(admin), parsed.data, await requestMeta());
    logger.info("sso.provider_removed", { providerId: parsed.data, actorId: admin.id });
    refresh();
    return { status: "success", providerId: parsed.data };
  } catch (error) {
    return failure(error);
  }
}
