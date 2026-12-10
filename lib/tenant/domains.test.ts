import { describe, expect, it } from "vitest";
import { DomainDirectory, STATUS_TTL_MS } from "./domains";

const noHosts = async () => ({ rows: [] });

function directory(statuses: Record<string, string>) {
  let now = 1_000;
  const reads: string[] = [];
  let fail = false;
  const dir = new DomainDirectory(
    noHosts,
    () => now,
    async (id) => {
      reads.push(id);
      if (fail) throw new Error("database away");
      return statuses[id] ?? null;
    },
  );
  return {
    dir,
    reads,
    advance: (ms: number) => (now += ms),
    failNext: (value: boolean) => (fail = value),
  };
}

describe("DomainDirectory.statusOf", () => {
  it("reads each organization's status once while it is fresh", async () => {
    const { dir, reads, advance } = directory({ a: "active", b: "suspended" });
    expect(await dir.statusOf("a")).toBe("active");
    expect(await dir.statusOf("a")).toBe("active");
    expect(await dir.statusOf("b")).toBe("suspended");
    expect(reads).toEqual(["a", "b"]);
    advance(STATUS_TTL_MS + 1);
    await dir.statusOf("a");
    expect(reads).toEqual(["a", "b", "a"]);
  });

  it("serves only an active organization; a missing one serves nobody", async () => {
    const { dir } = directory({ a: "active", b: "suspended", c: "cancelled" });
    expect(await dir.isServing("a")).toBe(true);
    expect(await dir.isServing("b")).toBe(false);
    expect(await dir.isServing("c")).toBe(false);
    expect(await dir.isServing("gone")).toBe(false);
  });

  it("does not cache a failed read", async () => {
    const { dir, reads, failNext } = directory({ a: "active" });
    failNext(true);
    await expect(dir.statusOf("a")).rejects.toThrow("database away");
    failNext(false);
    expect(await dir.statusOf("a")).toBe("active");
    expect(reads).toEqual(["a", "a"]);
  });

  it("reads afresh after clear() or forgetStatus()", async () => {
    const { dir, reads } = directory({ a: "active" });
    await dir.statusOf("a");
    dir.clear();
    await dir.statusOf("a");
    dir.forgetStatus("a");
    await dir.statusOf("a");
    expect(reads).toEqual(["a", "a", "a"]);
  });

  it("refuses without a status reader", async () => {
    await expect(new DomainDirectory(noHosts).statusOf("a")).rejects.toThrow();
  });
});
