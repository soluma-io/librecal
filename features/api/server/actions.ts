"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { type ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { answerConnect, revokeApiKey } from "./connect";

/** Settings > Connected apps (API-013): answer an app's request, revoke an app's key. */

const answerSchema = z.object({ token: z.string().min(16).max(256), answer: z.enum(["allow", "deny"]) });

export async function answerConnectAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireUser();
  const parsed = answerSchema.safeParse({ token: formData.get("token"), answer: formData.get("answer") });
  if (!parsed.success) return { status: "error", message: "This request could not be read. Start again from the app." };
  const allow = parsed.data.answer === "allow";
  const done = await answerConnect(getDb(), { loginToken: parsed.data.token, userId: me.id, allow, now: Date.now() });
  if (!done) return { status: "error", message: "This request has expired or was answered already. Start again from the app." };
  // No revalidatePath: refreshing this page would replace the answer with "this link was used".
  return { status: "success", message: allow ? "allowed" : "denied" };
}

const revokeSchema = z.object({ keyId: z.string().min(1).max(64) });

export async function revokeAppAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireUser();
  const parsed = revokeSchema.safeParse({ keyId: formData.get("keyId") });
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  const done = await revokeApiKey(getDb(), { userId: me.id, keyId: parsed.data.keyId, now: Date.now() });
  revalidatePath("/settings/apps");
  return done ? { status: "success", message: "Disconnected. The app can no longer reach your account." } : { status: "error", message: "This app was disconnected already." };
}
