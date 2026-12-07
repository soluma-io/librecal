"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { type ActionState, parsePayload } from "@/lib/actions";
import { requireAdminAction } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import { clientIp } from "@/lib/security/public-limits";
import { addDelegationSchema, checkDelegationSchema, delegationIdSchema, updateDelegationSchema } from "../schemas";
import { delegationDeps } from "./runtime";
import { addDelegation, checkDelegation, type DelegationActor, DelegationError, removeDelegation, updateDelegation } from "./service";

/** Administration > Integrations > Calendars (INT-020): delegations. Admins only; the service checks again. */

export type DelegationActionState = ActionState & { delegationId?: string };

const FORBIDDEN: DelegationActionState = { status: "error", message: "Only instance administrators can change these settings." };
const INVALID: DelegationActionState = { status: "error", message: "Invalid request." };
const FIX = "Please fix the highlighted fields.";

const refresh = () => revalidatePath("/settings/integrations", "layout");

async function signedInAdmin(): Promise<DelegationActor | null> {
  const admin = await requireAdminAction();
  if (!admin) return null;
  const h = await headers();
  return { id: admin.id, role: admin.role ?? "user", name: admin.name, email: admin.email, ip: clientIp(h), userAgent: h.get("user-agent") };
}

/** Domain errors as the form shows them; anything else is a bug and is thrown. */
function failure(error: unknown): DelegationActionState {
  if (!(error instanceof DelegationError)) throw error;
  switch (error.code) {
    case "FORBIDDEN":
      return FORBIDDEN;
    case "DUPLICATE":
      return { status: "error", message: FIX, fieldErrors: { domain: "This domain already has a delegation for this provider." } };
    case "INVALID_KEY":
      return { status: "error", message: FIX, fieldErrors: { keyJson: error.reason ?? "This is not a Google service account key (JSON)." } };
    case "WRONG_DOMAIN":
      return { status: "error", message: FIX, fieldErrors: { email: "Enter an address in the delegation's domain." } };
    default:
      return INVALID;
  }
}

export async function addDelegationAction(_prev: DelegationActionState, formData: FormData): Promise<DelegationActionState> {
  const actor = await signedInAdmin();
  if (!actor) return FORBIDDEN;
  const parsed = parsePayload(formData, addDelegationSchema);
  if (!parsed.ok) return parsed.state;
  try {
    const id = await addDelegation(delegationDeps(), actor, parsed.data);
    logger.info("delegation.added", { delegationId: id, actorId: actor.id, provider: parsed.data.provider });
    refresh();
    return { status: "success", message: "Delegation added.", delegationId: id };
  } catch (error) {
    return failure(error);
  }
}

/** Turns it on or off and/or replaces its key (the old key is gone for good). */
export async function updateDelegationAction(delegationId: string, _prev: DelegationActionState, formData: FormData): Promise<DelegationActionState> {
  const actor = await signedInAdmin();
  if (!actor) return FORBIDDEN;
  const id = delegationIdSchema.safeParse(delegationId);
  if (!id.success) return INVALID;
  const parsed = parsePayload(formData, updateDelegationSchema);
  if (!parsed.ok) return parsed.state;
  try {
    await updateDelegation(delegationDeps(), actor, id.data, parsed.data);
    refresh();
    return { status: "success", message: "Delegation saved.", delegationId: id.data };
  } catch (error) {
    return failure(error);
  }
}

export async function removeDelegationAction(delegationId: string): Promise<DelegationActionState> {
  const actor = await signedInAdmin();
  if (!actor) return FORBIDDEN;
  const id = delegationIdSchema.safeParse(delegationId);
  if (!id.success) return INVALID;
  try {
    await removeDelegation(delegationDeps(), actor, id.data);
    refresh();
    return { status: "success", delegationId: id.data };
  } catch (error) {
    return failure(error);
  }
}

/** "Check": a token for one address in the domain and that person's calendar list. */
export async function checkDelegationAction(delegationId: string, _prev: DelegationActionState, formData: FormData): Promise<DelegationActionState> {
  const actor = await signedInAdmin();
  if (!actor) return FORBIDDEN;
  const id = delegationIdSchema.safeParse(delegationId);
  if (!id.success) return INVALID;
  const parsed = checkDelegationSchema.safeParse({ email: formData.get("email") ?? "" });
  if (!parsed.success) return { status: "error", message: FIX, fieldErrors: { email: parsed.error.issues[0].message } };
  try {
    const result = await checkDelegation(delegationDeps(), actor, id.data, parsed.data);
    refresh();
    return result.ok
      ? { status: "success", message: `Access works. Calendars found: ${result.calendars}.`, delegationId: id.data }
      : { status: "error", message: result.message, delegationId: id.data };
  } catch (error) {
    return failure(error);
  }
}
