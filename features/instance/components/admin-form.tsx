"use client";

import { type ActionState, idle } from "@/lib/actions";
import { fromActionState, toFormData } from "@/lib/autosave";
import { useAutosave } from "@/lib/use-autosave";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * One admin settings tab's values, saved on change (rule 13) through its section's action. The
 * action validates the whole section, so each save sends the saved values with the changed field
 * on top: a refused field keeps its value and error and holds back nothing else. The page holds
 * the hook, not the tab, so switching tabs keeps what was typed.
 */
export function useAdminSettings<V extends Record<string, string | boolean>>(saved: V, action: Action) {
  return useAutosave<V>(saved, async (values) => fromActionState(await action(idle, toFormData(values))));
}
