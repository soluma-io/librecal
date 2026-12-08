"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { TeamError } from "@/features/teams/server/access";
import type { ActionState } from "@/lib/actions";
import { fieldErrors } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { MAX_ATTRIBUTE_CSV_BYTES } from "../csv";
import { attributeInputSchema, memberValuesSchema } from "../schemas";
import {
  AttributeError,
  deleteAttribute,
  exportAttributesCsv,
  importAttributesCsv,
  saveAttribute,
  setMemberAttributes,
} from "./service";
import { sessionActor } from "@/features/teams/server/actor";

/** TEAM-022 server actions. Authentication here; the services check that the person may manage the team. */

const teamPath = (teamId: string) => `/teams/${teamId}`;

const TEAM_MESSAGES: Partial<Record<TeamError["code"], string>> = {
  NOT_FOUND: "This team or item no longer exists.",
  FORBIDDEN: "Your role in this team doesn't allow that.",
  MEMBER_NOT_FOUND: "This person is no longer a member.",
};
const ATTRIBUTE_MESSAGES: Record<AttributeError["code"], string> = {
  NOT_FOUND: "This attribute no longer exists.",
  SLUG_TAKEN: "Another attribute already uses this key.",
  TYPE_IN_USE: "Members already have values for this attribute, so its type can't change.",
  INVALID: "Those values don't fit the attribute.",
};

/** Refusals that belong to one field of the attribute sheet. */
const ATTRIBUTE_FIELDS: Partial<Record<AttributeError["code"], string>> = { SLUG_TAKEN: "slug", TYPE_IN_USE: "type" };

async function guard<T extends ActionState>(fn: () => Promise<T>): Promise<T | ActionState> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof TeamError) return { status: "error", message: TEAM_MESSAGES[error.code] ?? "Something went wrong." };
    if (error instanceof AttributeError) {
      const message = ATTRIBUTE_MESSAGES[error.code];
      const field = ATTRIBUTE_FIELDS[error.code] ?? (error.code === "INVALID" && error.path === "options" ? "options" : undefined);
      return field ? { status: "error", message: "Please fix the highlighted fields.", fieldErrors: { [field]: message } } : { status: "error", message };
    }
    throw error;
  }
}

const invalid = (error: import("zod").ZodError): ActionState => ({
  status: "error",
  message: "Please fix the highlighted fields.",
  fieldErrors: fieldErrors(error),
});

export async function saveAttributeAction(teamId: string, id: string | null, payload: unknown): Promise<ActionState> {
  const user = await requireUser();
  const parsed = attributeInputSchema.safeParse(payload);
  if (!parsed.success) return invalid(parsed.error);
  return guard(async () => {
    await saveAttribute(getDb(), sessionActor(user), teamId, id, parsed.data);
    revalidatePath(teamPath(teamId));
    return { status: "success", message: "Attribute saved." };
  });
}

export async function deleteAttributeAction(teamId: string, id: string): Promise<ActionState> {
  const user = await requireUser();
  return guard(async () => {
    await deleteAttribute(getDb(), sessionActor(user), teamId, id);
    revalidatePath(teamPath(teamId));
    return { status: "success", message: "Attribute deleted." };
  });
}

export async function setMemberAttributesAction(teamId: string, userId: string, payload: unknown): Promise<ActionState> {
  const user = await requireUser();
  const parsed = memberValuesSchema.safeParse(payload);
  if (!parsed.success) return invalid(parsed.error);
  return guard(async () => {
    await setMemberAttributes(getDb(), sessionActor(user), teamId, userId, parsed.data);
    revalidatePath(teamPath(teamId));
    return { status: "success", message: "Attributes saved." };
  });
}

/** An import's outcome: how many members changed, and each line that did not, with its reason. */
export type ImportAttributesState = ActionState & { updated?: number; failed?: { line: number; message: string }[] };

export async function importAttributesCsvAction(teamId: string, _prev: ImportAttributesState, formData: FormData): Promise<ImportAttributesState> {
  const user = await requireUser();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose a CSV file to upload." };
  if (file.size > MAX_ATTRIBUTE_CSV_BYTES) return { status: "error", message: "The file is larger than 256 KB." };
  const text = await file.text();
  return guard(async (): Promise<ImportAttributesState> => {
    const { updated, failed } = await importAttributesCsv(getDb(), sessionActor(user), teamId, text);
    revalidatePath(teamPath(teamId));
    return { status: updated > 0 || failed.length === 0 ? "success" : "error", updated, failed };
  });
}

export async function exportAttributesCsvAction(teamId: string): Promise<ActionState & { filename?: string; csv?: string }> {
  const user = await requireUser({ access: "read" });
  return guard(async () => ({
    status: "success" as const,
    ...(await exportAttributesCsv(getDb(), sessionActor(user), teamId)),
  }));
}
