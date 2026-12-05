import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AutosaveState, createAutosave, fromActionState, toFormData } from "./autosave";

type V = { name: string; username: string; theme: string; group: boolean };
const SAVED: V = { name: "Sam", username: "sam", theme: "system", group: false };

function setup(save: (v: V) => Promise<Awaited<ReturnType<typeof fromActionState>>>) {
  const states: AutosaveState<V>[] = [];
  const engine = createAutosave<V>({ saved: SAVED, save, delay: 500, onChange: (s) => states.push(s) });
  return { engine, last: () => states.at(-1) ?? engine.state };
}

describe("createAutosave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saves a switch or a select at once, with the saved values for every other field", async () => {
    const save = vi.fn(async () => ({ ok: true as const }));
    const { engine, last } = setup(save);
    engine.set("group", true);
    await vi.runAllTimersAsync();
    expect(save).toHaveBeenCalledWith({ ...SAVED, group: true }, "group");
    expect(last().saving).toBe(false);
    expect(last().dirty).toBe(false);
  });

  it("debounces text: one save half a second after typing stops", async () => {
    const save = vi.fn(async () => ({ ok: true as const }));
    const { engine } = setup(save);
    engine.set("name", "Sa", { debounce: true });
    await vi.advanceTimersByTimeAsync(300);
    engine.set("name", "Sammy", { debounce: true });
    await vi.advanceTimersByTimeAsync(499);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ ...SAVED, name: "Sammy" }, "name");
  });

  it("flush saves a pending text field at once (on blur)", async () => {
    const save = vi.fn(async () => ({ ok: true as const }));
    const { engine } = setup(save);
    engine.set("name", "Sammy", { debounce: true });
    engine.flush("name");
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.runAllTimersAsync();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("keeps a refused value, shows its error at the field, and does not let it block other fields", async () => {
    const save = vi.fn(async (v: V) =>
      v.username === "taken" ? { ok: false as const, fieldErrors: { username: "This username is already taken" } } : { ok: true as const },
    );
    const { engine, last } = setup(save);
    engine.set("username", "taken", { debounce: true });
    await vi.runAllTimersAsync();
    expect(last().values.username).toBe("taken");
    expect(last().errors.username).toBe("This username is already taken");
    expect(last().dirty).toBe(true);

    engine.set("theme", "dark");
    await vi.runAllTimersAsync();
    expect(save).toHaveBeenLastCalledWith({ ...SAVED, theme: "dark" }, "theme");
    expect(last().errors.username).toBe("This username is already taken");

    engine.set("username", "sam2", { debounce: true });
    await vi.runAllTimersAsync();
    expect(save).toHaveBeenLastCalledWith({ ...SAVED, theme: "dark", username: "sam2" }, "username");
    expect(last().errors).toEqual({});
    expect(last().dirty).toBe(false);
  });

  it("marks the changed field when the refusal names another field", async () => {
    const save = vi.fn(async () => ({ ok: false as const, message: "Please fix the highlighted fields.", fieldErrors: { name: "Too close" } }));
    const { engine, last } = setup(save);
    engine.set("theme", "dark");
    await vi.runAllTimersAsync();
    expect(last().errors.name).toBe("Too close");
    expect(last().errors.theme).toMatch(/^Not saved/);
  });

  it("uses the action's message when it names no field", async () => {
    const save = vi.fn(async () => ({ ok: false as const, message: "Your role in this team doesn't allow that." }));
    const { engine, last } = setup(save);
    engine.set("name", "x", { debounce: true });
    await vi.runAllTimersAsync();
    expect(last().errors.name).toBe("Your role in this team doesn't allow that.");
  });

  it("a save that throws keeps the value and says it was not saved", async () => {
    const save = vi.fn(async () => {
      throw new Error("offline");
    });
    const { engine, last } = setup(save);
    engine.set("group", true);
    await vi.runAllTimersAsync();
    expect(last().values.group).toBe(true);
    expect(last().errors.group).toMatch(/couldn't save/i);
    expect(last().dirty).toBe(true);
  });

  it("runs saves one after another, each on top of the last saved values", async () => {
    let release: () => void = () => {};
    const calls: V[] = [];
    const save = vi.fn((v: V) => {
      calls.push(v);
      return calls.length === 1 ? new Promise<{ ok: true }>((r) => (release = () => r({ ok: true }))) : Promise.resolve({ ok: true as const });
    });
    const { engine, last } = setup(save);
    engine.set("group", true);
    await vi.advanceTimersByTimeAsync(0);
    engine.set("theme", "dark");
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect(last().saving).toBe(true);
    release();
    await vi.runAllTimersAsync();
    expect(calls[1]).toEqual({ ...SAVED, group: true, theme: "dark" });
  });
});

describe("toFormData", () => {
  it("sends text as is and a switch as a ticked checkbox", () => {
    const data = toFormData({ name: "Sam", group: true, other: false });
    expect(data.get("name")).toBe("Sam");
    expect(data.get("group")).toBe("on");
    expect(data.has("other")).toBe(false);
  });
});

describe("fromActionState", () => {
  it("maps success and errors", () => {
    expect(fromActionState({ status: "success" })).toEqual({ ok: true });
    expect(fromActionState({ status: "idle" })).toEqual({ ok: true });
    expect(fromActionState({ status: "error", message: "m", fieldErrors: { a: "b" } })).toEqual({ ok: false, message: "m", fieldErrors: { a: "b" } });
  });
});
