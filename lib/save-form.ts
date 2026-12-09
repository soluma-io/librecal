import type { AutosaveState, SaveOutcome } from "./autosave";

/**
 * Saving from the save footer (docs/04-development/ui-shell.md §3): an item's own page (an app, a
 * team's settings) keeps its changes until Save, like every other editor. It has the same shape as
 * createAutosave's, so the configuration fields (TextSetting, SwitchSetting…) bind to either:
 * `set` only changes a value, `flush` does nothing, and `submit` saves every changed field at once.
 *
 * A refused save keeps the values and puts the errors under their fields; nothing is saved until
 * they are fixed. `reset` puts back the saved values (the footer's Discard).
 */
type Values = Record<string, unknown>;

export type SaveFormState<V extends Values> = AutosaveState<V> & {
  /** Why the last save was refused, for the footer's note. */
  message?: string;
  /** The last Save went through, and nothing changed since. */
  saved: boolean;
};

export type SaveFormOutcome = SaveOutcome & { stored?: string[] };

export const NOT_SAVED_FIELDS = "Not saved: fix the highlighted fields.";
export const SAVE_OFFLINE = "Couldn't save. Check your connection and try again.";

export function createSaveForm<V extends Values>({
  saved: initial,
  save: initialSave,
}: {
  saved: V;
  /**
   * Gets every value and the names of the fields that changed since the last save. A save made of
   * several requests that fails part way names the fields it did store (`stored`), so they count as saved.
   */
  save: (values: V, changed: (keyof V & string)[]) => Promise<SaveFormOutcome>;
}) {
  let save = initialSave;
  const listeners = new Set<() => void>();
  let saved = { ...initial };
  let values = { ...initial };
  let errors: Record<string, string> = {};
  let message: string | undefined;
  let saving = false;
  let justSaved = false;

  const changed = () => Object.keys(values).filter((k) => !Object.is(values[k], saved[k])) as (keyof V & string)[];
  const snapshot = (): SaveFormState<V> => ({
    values,
    errors: errors as SaveFormState<V>["errors"],
    saving,
    dirty: changed().length > 0,
    message,
    saved: justSaved,
  });
  const emit = () => {
    engine.state = snapshot();
    for (const listener of listeners) listener();
  };

  const engine = {
    state: snapshot(),
    /** Change one field; nothing is sent until Save. The options are autosave's, and ignored. */
    set<K extends keyof V & string>(field: K, value: V[K], _opts?: { debounce?: boolean }) {
      values = { ...values, [field]: value };
      if (field in errors) {
        const { [field]: _fixed, ...rest } = errors;
        errors = rest;
        // Every highlighted field fixed: the footer stops saying the save was refused.
        if (message === NOT_SAVED_FIELDS && Object.keys(errors).length === 0) message = undefined;
      }
      justSaved = false;
      emit();
    },
    /** Nothing waits to be sent: Save sends. */
    flush(_field: keyof V & string) {},
    /** Saves every changed field; resolves once the answer is in. */
    async submit() {
      const fields = changed();
      if (saving || fields.length === 0) return;
      const sent = values;
      saving = true;
      message = undefined;
      emit();
      let outcome: SaveFormOutcome;
      try {
        outcome = await save(sent, fields);
      } catch {
        outcome = { ok: false, message: SAVE_OFFLINE };
      }
      saving = false;
      if (outcome.ok) {
        saved = sent;
        errors = {};
        justSaved = Object.is(values, sent);
      } else {
        if (outcome.stored?.length) saved = { ...saved, ...Object.fromEntries(outcome.stored.map((k) => [k, sent[k]])) };
        const named = Object.entries(outcome.fieldErrors ?? {}).filter((e): e is [string, string] => typeof e[1] === "string");
        errors = Object.fromEntries(named);
        message = named.length ? NOT_SAVED_FIELDS : (outcome.message ?? SAVE_OFFLINE);
      }
      emit();
    },
    /** Puts back the saved values. */
    reset() {
      values = { ...saved };
      errors = {};
      message = undefined;
      emit();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: (): SaveFormState<V> => engine.state,
    setSave(next: typeof initialSave) {
      save = next;
    },
  };
  return engine;
}
