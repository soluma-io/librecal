import { describe, expect, it } from "vitest";
import { stickyHosts } from "./sticky";

const h = (id: string, fixed = false) => ({ host: { id }, fixed });

describe("stickyHosts (TEAM-012)", () => {
  it("keeps fixed hosts and only the previous organizer from the pool", () => {
    expect(stickyHosts([h("f", true), h("a"), h("b")], "b").map((x) => x.host.id)).toEqual(["f", "b"]);
  });
  it("falls back to everyone when the previous organizer is no longer a pool host", () => {
    expect(stickyHosts([h("a"), h("b")], "gone").map((x) => x.host.id)).toEqual(["a", "b"]);
  });
  it("ignores a previous organizer who is a fixed host", () => {
    expect(stickyHosts([h("f", true), h("a")], "f").map((x) => x.host.id)).toEqual(["f", "a"]);
  });
  it("is a no-op without a previous organizer", () => {
    expect(stickyHosts([h("a")], null)).toEqual([h("a")]);
  });
});
