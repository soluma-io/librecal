"use server";

import { getDb } from "@/db/client";
import { type ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { TeamError } from "@/features/teams/server/access";
import { previewRouting, type RoutingPreview } from "./preview";
import { RoutingError } from "./service";
import { sessionActor } from "@/features/teams/server/actor";

export type PreviewState = ActionState & { preview?: RoutingPreview };

/** The builder's "Test Preview": routes sample answers without storing anything. */
export async function previewRoutingAction(formId: string, answers: unknown): Promise<PreviewState> {
  const user = await requireUser({ access: "read" });
  try {
    const preview = await previewRouting(getDb(), sessionActor(user), formId, answers);
    return { status: "success", preview };
  } catch (error) {
    if (error instanceof RoutingError && error.code === "INVALID_ANSWERS") {
      return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: error.fieldErrors };
    }
    if (error instanceof RoutingError || error instanceof TeamError) {
      return { status: "error", message: "This routing form no longer exists." };
    }
    throw error;
  }
}
