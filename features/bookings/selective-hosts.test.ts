import { describe, expect, it } from "vitest";
import type { HostPlan } from "./server/create";
import { narrowHosts, parseHostsParam, selectHosts } from "./selective-hosts";

const plan = (username: string): HostPlan => ({
  host: { id: username, name: username, email: `${username}@example.com`, username, timeZone: "UTC", locale: "en", timeFormat: 24, image: null },
  fixed: true,
  weight: 100,
  priority: 2,
  scheduleId: null,
  groupId: null,
});
const hosts = [plan("cy"), plan("dee"), plan("bob")];

describe("selectHosts", () => {
  it("keeps everyone when nothing is selected", () => {
    expect(selectHosts(hosts, null)).toBe(hosts);
  });
  it("keeps the named hosts in host order", () => {
    expect(selectHosts(hosts, ["bob", "cy"])?.map((h) => h.host.username)).toEqual(["cy", "bob"]);
  });
  it("is case-insensitive and ignores repeats", () => {
    expect(selectHosts(hosts, ["CY", "cy"])?.map((h) => h.host.username)).toEqual(["cy"]);
  });
  it("gives null for an unknown username", () => {
    expect(selectHosts(hosts, ["cy", "nobody"])).toBeNull();
  });
  it("gives null for an empty selection", () => {
    expect(selectHosts(hosts, [])).toBeNull();
  });
});

describe("parseHostsParam", () => {
  it("splits a comma list", () => expect(parseHostsParam("cy, dee")).toEqual(["cy", "dee"]));
  it("is null when absent or blank", () => {
    expect(parseHostsParam(undefined)).toBeNull();
    expect(parseHostsParam("")).toBeNull();
  });
});

describe("narrowHosts", () => {
  const flagged = { schedulingType: "collective" as const, allowSelectiveHosts: true };
  it("narrows a collective type that opted in", () => {
    expect(narrowHosts(flagged, hosts, ["cy"])?.length).toBe(1);
  });
  it("ignores the parameter without the opt-in", () => {
    expect(narrowHosts({ ...flagged, allowSelectiveHosts: false }, hosts, ["cy"])).toBe(hosts);
  });
  it("ignores the parameter for round robin", () => {
    expect(narrowHosts({ schedulingType: "round_robin", allowSelectiveHosts: true }, hosts, ["cy"])).toBe(hosts);
  });
  it("gives null for an unknown username when opted in", () => {
    expect(narrowHosts(flagged, hosts, ["zed"])).toBeNull();
  });
});
