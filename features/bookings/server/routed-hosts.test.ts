import { describe, expect, it } from "vitest";
import type { HostPlan } from "./create";
import { narrowToRouted } from "./routed-hosts";

const plan = (id: string, fixed = false): HostPlan => ({
  host: { id, name: id, email: `${id}@example.com`, username: id, timeZone: "UTC", locale: "en", timeFormat: 24, image: null },
  fixed,
  weight: 100,
  priority: 2,
  scheduleId: null,
  groupId: null,
});

describe("narrowToRouted", () => {
  const plans = [plan("ada", true), plan("bob"), plan("cy"), plan("dee")];
  it("keeps fixed hosts and the routed pool hosts", () => {
    expect(narrowToRouted(plans, [{ userId: "cy", weight: null }, { userId: "dee", weight: null }]).map((p) => p.host.id)).toEqual(["ada", "cy", "dee"]);
  });
  it("returns the input when no pool host is left", () => {
    expect(narrowToRouted(plans, [{ userId: "gone", weight: null }])).toBe(plans);
    expect(narrowToRouted(plans, [])).toBe(plans);
  });
  it("replaces a routed pool host's weight and keeps its own when the routed weight is null", () => {
    const out = narrowToRouted(plans, [{ userId: "bob", weight: 300 }, { userId: "cy", weight: null }]);
    expect(out.map((p) => [p.host.id, p.weight])).toEqual([["ada", 100], ["bob", 300], ["cy", 100]]);
  });
});
