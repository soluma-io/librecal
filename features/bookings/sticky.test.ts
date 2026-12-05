import { describe, expect, it } from "vitest";
import { stickyHosts } from "./sticky";

const h = (id: string, fixed = false, groupId?: string) => ({ host: { id }, fixed, groupId });

describe("stickyHosts (TEAM-012)", () => {
  it("keeps fixed hosts and only the previous organizer from the pool", () => {
    expect(stickyHosts([h("f", true), h("a"), h("b")], ["b"]).map((x) => x.host.id)).toEqual(["f", "b"]);
  });
  it("falls back to everyone when the previous organizer is no longer a pool host", () => {
    expect(stickyHosts([h("a"), h("b")], ["gone"]).map((x) => x.host.id)).toEqual(["a", "b"]);
  });
  it("ignores a previous organizer who is a fixed host", () => {
    expect(stickyHosts([h("f", true), h("a")], ["f"]).map((x) => x.host.id)).toEqual(["f", "a"]);
  });
  it("is a no-op without a previous organizer", () => {
    expect(stickyHosts([h("a")], [])).toEqual([h("a")]);
  });
  it("keeps one previous host per group and re-opens a group whose host left", () => {
    const hosts = [h("f", true), h("a1", false, "g1"), h("a2", false, "g1"), h("b1", false, "g2"), h("b2", false, "g2")];
    expect(stickyHosts(hosts, ["a2", "b1"]).map((x) => x.host.id)).toEqual(["f", "a2", "b1"]);
    expect(stickyHosts(hosts, ["a2", "gone"]).map((x) => x.host.id)).toEqual(["f", "a2", "b1", "b2"]);
  });
});
