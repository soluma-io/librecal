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
    expect(narrowToRouted(plans, [{ userId: "cy" }, { userId: "dee" }]).map((p) => p.host.id)).toEqual(["ada", "cy", "dee"]);
  });
  it("returns the input when no pool host is left", () => {
    expect(narrowToRouted(plans, [{ userId: "gone" }])).toBe(plans);
    expect(narrowToRouted(plans, [])).toBe(plans);
  });
});
