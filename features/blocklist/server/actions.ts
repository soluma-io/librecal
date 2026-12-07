"use server";

import { headers } from "next/headers";
import { getDb } from "@/db/client";
import { type ActionState, parsePayload } from "@/lib/actions";
import { requireAdminAction } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import { clientIp } from "@/lib/security/public-limits";
import { addBlocklistSchema, removeBlocklistSchema } from "../schemas";
import { addBlocklistEntries, type BlocklistMeta, removeBlocklistEntry } from "./service";

/**
 * Administration: add to and remove from the server's blocklist (ADM-015). The service re-checks
 * the admin role. The section refreshes itself after a change, wherever it is placed.
 */

const FORBIDDEN: ActionState = { status: "error", message: "Only admins can manage the blocklist." };

async function requestMeta(): Promise<BlocklistMeta> {
  const h = await headers();
  const ip = clientIp(h);
  return { ip: ip === "unknown" ? null : ip, userAgent: h.get("user-agent"), now: Date.now() };
}

const refusedValues = (message: string): ActionState => ({ status: "error", message, fieldErrors: { values: message } });

function listedRefusal(reason: "INVALID" | "DUPLICATE", kind: "email" | "domain", list: string): string {
  if (reason === "DUPLICATE") return `Already on the blocklist: ${list}`;
  return kind === "email" ? `Not a valid email address: ${list}` : `Not a valid domain: ${list}`;
}

export async function addBlocklistAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = parsePayload(formData, addBlocklistSchema);
  if (!parsed.ok) return parsed.state;
  const { kind, values, reason } = parsed.data;
  const result = await addBlocklistEntries(getDb(), admin.id, { kind, values, reason }, await requestMeta());
  if (!result.ok) {
    if (result.reason === "FORBIDDEN") return FORBIDDEN;
    return refusedValues(result.reason === "EMPTY" ? "Enter at least one email address or domain." : listedRefusal(result.reason, kind, result.values.join(", ")));
  }
  logger.info("admin.blocklist_added", { actorId: admin.id, count: result.added.length, kind });
  return { status: "success", message: "Added to the blocklist." };
}

export async function removeBlocklistAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = removeBlocklistSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  const result = await removeBlocklistEntry(getDb(), admin.id, parsed.data.id, await requestMeta());
  if (!result.ok) return result.reason === "FORBIDDEN" ? FORBIDDEN : { status: "error", message: "This entry was already removed." };
  logger.info("admin.blocklist_removed", { actorId: admin.id, entryId: parsed.data.id });
  return { status: "success", message: "Removed from the blocklist." };
}
