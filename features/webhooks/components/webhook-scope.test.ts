import { describe, expect, it } from "vitest";
import { translator } from "@/lib/i18n/translator";
import {
  countByKind,
  filterText,
  matchesFilter,
  parseScopeFilter,
  type ScopeNames,
  type ScopeT,
  scopeFilterParam,
  scopeFromFields,
  scopeOfRow,
  scopeText,
  webhooksHref,
} from "./webhook-scope";

const names: ScopeNames = { teams: { t1: "Sales" }, people: { u1: "Ana Ruiz" }, eventTypes: { e1: "Intro call" } };
const tIn = (locale: "en" | "de"): ScopeT => {
  const t = translator(locale, "integrations");
  return (key, values) => t(`webhooks.scope.${key}`, values);
};
const kindsIn = (locale: "en" | "de") => {
  const t = translator(locale, "integrations");
  return {
    organization: t("webhooks.kinds.organization"),
    team: t("webhooks.kinds.team"),
    person: t("webhooks.kinds.person"),
    eventType: t("webhooks.kinds.eventType"),
  };
};
const row = (over: Partial<Parameters<typeof scopeOfRow>[0]> = {}) => ({
  instanceWide: false,
  teamId: null,
  eventTypeId: null,
  ownerUserId: "u1",
  ...over,
});

describe("parseScopeFilter", () => {
  it("reads a whole kind", () => {
    expect(parseScopeFilter("organization")).toEqual({ kind: "organization" });
    expect(parseScopeFilter("team")).toEqual({ kind: "team" });
    expect(parseScopeFilter("person")).toEqual({ kind: "person" });
    expect(parseScopeFilter("event-type")).toEqual({ kind: "eventType" });
  });
  it("reads one target of a kind", () => {
    expect(parseScopeFilter("team:9b2c-11")).toEqual({ kind: "team", id: "9b2c-11" });
    expect(parseScopeFilter("person:u1")).toEqual({ kind: "person", id: "u1" });
    expect(parseScopeFilter("event-type:e1")).toEqual({ kind: "eventType", id: "e1" });
  });
  it("is no filter for anything else", () => {
    for (const value of [
      undefined,
      null,
      "",
      "teams",
      "eventType",
      "organization:x",
      "team:",
      "team:a b",
      "team:../x",
      `team:${"a".repeat(65)}`,
    ]) {
      expect(parseScopeFilter(value)).toBeNull();
    }
  });
  it("round-trips through the address", () => {
    for (const value of ["organization", "team", "team:t1", "person:u1", "event-type", "event-type:e1"]) {
      expect(scopeFilterParam(parseScopeFilter(value)!)).toBe(value);
    }
    expect(webhooksHref({ kind: "team", id: "t1" })).toBe("/admin/integrations?scope=team%3At1");
    expect(webhooksHref(null)).toBe("/admin/integrations");
  });
});

describe("scopeOfRow", () => {
  it("names the one scope a row has", () => {
    expect(scopeOfRow(row({ instanceWide: true }))).toEqual({ kind: "organization" });
    expect(scopeOfRow(row({ teamId: "t1" }))).toEqual({ kind: "team", id: "t1" });
    expect(scopeOfRow(row({ eventTypeId: "e1" }))).toEqual({ kind: "eventType", id: "e1" });
  });
  it("is the owner's bookings when no scope column is set", () => {
    expect(scopeOfRow(row())).toEqual({ kind: "person", id: "u1" });
  });
});

describe("matchesFilter", () => {
  it("keeps everything without a filter", () => {
    expect(matchesFilter({ kind: "organization" }, null)).toBe(true);
  });
  it("keeps a kind, or one target of it", () => {
    expect(matchesFilter({ kind: "team", id: "t1" }, { kind: "team" })).toBe(true);
    expect(matchesFilter({ kind: "team", id: "t1" }, { kind: "team", id: "t1" })).toBe(true);
    expect(matchesFilter({ kind: "team", id: "t2" }, { kind: "team", id: "t1" })).toBe(false);
    expect(matchesFilter({ kind: "person", id: "t1" }, { kind: "team", id: "t1" })).toBe(false);
    expect(matchesFilter({ kind: "organization" }, { kind: "organization" })).toBe(true);
  });
});

describe("scopeText", () => {
  it("reads each scope as the Scope column shows it", () => {
    const t = tIn("en");
    expect(scopeText({ kind: "organization" }, names, t)).toBe("Organization");
    expect(scopeText({ kind: "team", id: "t1" }, names, t)).toBe("Team Sales");
    expect(scopeText({ kind: "person", id: "u1" }, names, t)).toBe("Ana Ruiz's bookings");
    expect(scopeText({ kind: "eventType", id: "e1" }, names, t)).toBe("Event type Intro call");
  });
  it("speaks German", () => {
    const t = tIn("de");
    expect(scopeText({ kind: "organization" }, names, t)).toBe("Organisation");
    expect(scopeText({ kind: "person", id: "u1" }, names, t)).toBe("Buchungen von Ana Ruiz");
    expect(scopeText({ kind: "eventType", id: "e1" }, names, t)).toBe("Ereignistyp Intro call");
  });
  it("falls back to the id of a target that is gone", () => {
    expect(scopeText({ kind: "team", id: "gone" }, names, tIn("en"))).toBe("Team gone");
  });
  it("reads a filter as its kind's plural or its one target", () => {
    expect(filterText({ kind: "team" }, names, tIn("en"), kindsIn("en"))).toBe("Teams");
    expect(filterText({ kind: "team", id: "t1" }, names, tIn("en"), kindsIn("en"))).toBe("Team Sales");
    expect(filterText({ kind: "eventType" }, names, tIn("de"), kindsIn("de"))).toBe("Ereignistypen");
  });
});

describe("scopeFromFields", () => {
  it("is nothing until a scope is picked (none is preselected)", () => {
    expect(scopeFromFields("", "")).toBeNull();
    expect(scopeFromFields(null, undefined)).toBeNull();
    expect(scopeFromFields("team", "")).toBeNull();
    expect(scopeFromFields("person", null)).toBeNull();
    expect(scopeFromFields("everyone", "x")).toBeNull();
  });
  it("needs no target for the organization", () => {
    expect(scopeFromFields("organization", "")).toEqual({ kind: "organization" });
  });
  it("takes the kind with its target", () => {
    expect(scopeFromFields("team", "t1")).toEqual({ kind: "team", id: "t1" });
    expect(scopeFromFields("person", "u1")).toEqual({ kind: "person", id: "u1" });
    expect(scopeFromFields("eventType", "e1")).toEqual({ kind: "eventType", id: "e1" });
  });
});

describe("countByKind", () => {
  it("counts the webhooks of each kind", () => {
    expect(countByKind([{ kind: "organization" }, { kind: "team", id: "a" }, { kind: "team", id: "b" }])).toEqual({
      organization: 1,
      team: 2,
      person: 0,
      eventType: 0,
    });
  });
});
