import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/db/client";
import { type DeletionPayments, deletionPaymentsFor } from "./deletion";

const fromRuntime: DeletionPayments = { enqueue: vi.fn(), closeCheckout: null, cipher: null };
const deletionPayments = vi.fn(async () => fromRuntime);
vi.mock("./runtime", () => ({ deletionPayments }));

const db = {} as Database;

describe("deletionPaymentsFor", () => {
  it("uses the dependencies it is given", async () => {
    const given: DeletionPayments = { enqueue: vi.fn(), closeCheckout: vi.fn(), cipher: null };
    expect(await deletionPaymentsFor(db, given)()).toBe(given);
    expect(deletionPayments).not.toHaveBeenCalled();
  });

  it("falls back to the web process's own, loaded once and only when asked", async () => {
    const resolve = deletionPaymentsFor(db);
    expect(deletionPayments).not.toHaveBeenCalled();
    expect(await resolve()).toBe(fromRuntime);
    expect(await resolve()).toBe(fromRuntime);
    expect(deletionPayments).toHaveBeenCalledTimes(1);
    expect(deletionPayments).toHaveBeenCalledWith(db);
  });
});
