"use client";

import { type ActionState, idle } from "@/lib/actions";
import { fromActionState, type SaveOutcome, toFormData } from "@/lib/autosave";
import { useServerText } from "@/lib/i18n/server-text-client";
import { useAutosave } from "@/lib/use-autosave";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * One admin settings tab's values, saved on change (rule 13) through its section's action. The
 * action validates the whole section, so each save sends the saved values with the changed field
 * on top: a refused field keeps its value and error and holds back nothing else. The page holds
 * the hook, not the tab, so switching tabs keeps what was typed. The server's English refusals
 * are shown in the page's language.
 */
export function useAdminSettings<V extends Record<string, string | boolean>>(saved: V, action: Action) {
  const serverText = useServerText();
  return useAutosave<V>(saved, async (values): Promise<SaveOutcome> => {
    const outcome = fromActionState(await action(idle, toFormData(values)));
    if (outcome.ok) return outcome;
    const fieldErrors = outcome.fieldErrors && Object.fromEntries(Object.entries(outcome.fieldErrors).map(([key, text]) => [key, serverText(text)]));
    return { ok: false, message: serverText(outcome.message), fieldErrors };
  });
}
