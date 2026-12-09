import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "./autosave";
import { createSaveForm, NOT_SAVED_FIELDS } from "./save-form";

const make = (save: () => Promise<SaveOutcome> = vi.fn(async (): Promise<SaveOutcome> => ({ ok: true }))) => ({
  save,
  form: createSaveForm({ saved: { name: "Ada", day: "4" }, save }),
});

describe("createSaveForm", () => {
  it("sends nothing until Save, then every changed field at once", async () => {
    const { save, form } = make();
    form.set("name", "Ada Lovelace", { debounce: true });
    form.flush("name");
    form.set("day", "5");
    expect(save).not.toHaveBeenCalled();
    expect(form.getState().dirty).toBe(true);
    await form.submit();
    expect(save).toHaveBeenCalledWith({ name: "Ada Lovelace", day: "5" }, ["name", "day"]);
    expect(form.getState()).toMatchObject({ dirty: false, saved: true, saving: false, errors: {} });
  });

  it("does not send when nothing changed", async () => {
    const { save, form } = make();
    form.set("name", "Ada");
    await form.submit();
    expect(save).not.toHaveBeenCalled();
  });

  it("keeps a refused value with its error under the field and a note for the footer", async () => {
    const { form } = make(vi.fn(async () => ({ ok: false as const, fieldErrors: { day: "Enter a whole number." } })));
    form.set("day", "x");
    await form.submit();
    expect(form.getState()).toMatchObject({ dirty: true, saved: false, errors: { day: "Enter a whole number." }, message: NOT_SAVED_FIELDS });
    form.set("day", "6");
    expect(form.getState().errors).toEqual({});
  });

  it("names a refusal without a field, and a lost connection", async () => {
    const refused = make(vi.fn(async () => ({ ok: false as const, message: "Only admins can change this." })));
    refused.form.set("name", "B");
    await refused.form.submit();
    expect(refused.form.getState().message).toBe("Only admins can change this.");
    const offline = make(vi.fn(async () => Promise.reject(new Error("fetch failed"))));
    offline.form.set("name", "B");
    await offline.form.submit();
    expect(offline.form.getState().message).toMatch(/Couldn't save/);
  });

  it("puts the saved values back on reset", async () => {
    const { form } = make();
    form.set("name", "Grace");
    form.reset();
    expect(form.getState()).toMatchObject({ values: { name: "Ada", day: "4" }, dirty: false });
  });

  it("stops saying the save was refused once every highlighted field is fixed", async () => {
    const { form } = make(vi.fn(async (): Promise<SaveOutcome> => ({ ok: false, fieldErrors: { day: "Enter a whole number." } })));
    form.set("day", "x");
    await form.submit();
    form.set("day", "6");
    expect(form.getState().message).toBeUndefined();
  });

  it("counts as saved what a save stored before it was refused", async () => {
    const form = createSaveForm({
      saved: { name: "Ada", day: "4" },
      save: async () => ({ ok: false, message: "Limits refused.", stored: ["name"] }),
    });
    form.set("name", "Ada L");
    form.set("day", "5");
    await form.submit();
    form.reset();
    expect(form.getState().values).toEqual({ name: "Ada L", day: "4" });
  });
});
