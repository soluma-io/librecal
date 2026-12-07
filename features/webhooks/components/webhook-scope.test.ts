import { describe, expect, it } from "vitest";
import { translator } from "@/lib/i18n/translator";
import {
  countByKind,
  filterText,
  matchesFilter,
  parseWebhookFilter,
  parseWebhookTarget,
  type ScopeT,
  scopeText,
  scopeToken,
  targetFromFields,
  type WebhookScopeInfo,
  webhooksHref,
} from "./webhook-scope";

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
const org: WebhookScopeInfo = { kind: "organization" };
const sales: WebhookScopeInfo = { kind: "team", teamId: "t1", teamName: "Sales" };
const ana: WebhookScopeInfo = { kind: "person", userId: "u1", name: "Ana Ruiz" };
const intro: WebhookScopeInfo = { kind: "eventType", eventTypeId: "e1", title: "Intro call", teamId: null };

describe("parseWebhookFilter", () => {
  it("reads a whole kind", () => {
    expect(parseWebhookFilter("organization")).toEqual({ kind: "organization" });
    expect(parseWebhookFilter("team")).toEqual({ kind: "team" });
    expect(parseWebhookFilter("person")).toEqual({ kind: "person" });
    expect(parseWebhookFilter("event-type")).toEqual({ kind: "eventType" });
  });
  it("reads one target of a kind", () => {
    expect(parseWebhookFilter("team:9b2c-11")).toEqual({ kind: "team", id: "9b2c-11" });
    expect(parseWebhookFilter("person:u1")).toEqual({ kind: "person", id: "u1" });
    expect(parseWebhookFilter("event-type:e1")).toEqual({ kind: "eventType", id: "e1" });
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
      expect(parseWebhookFilter(value)).toBeNull();
    }
  });
  it("round-trips through the address", () => {
    for (const value of ["organization", "team", "team:t1", "person:u1", "event-type", "event-type:e1"]) {
      expect(scopeToken(parseWebhookFilter(value)!)).toBe(value);
    }
    expect(webhooksHref({ kind: "team", id: "t1" })).toBe("/admin/integrations?scope=team%3At1");
    expect(webhooksHref(null)).toBe("/admin/integrations");
  });
});

describe("targets", () => {
  it("writes a target as its token", () => {
    expect(scopeToken({ kind: "organization" })).toBe("organization");
    expect(scopeToken({ kind: "team", teamId: "t1" })).toBe("team:t1");
    expect(scopeToken({ kind: "person", userId: "u1" })).toBe("person:u1");
    expect(scopeToken({ kind: "eventType", eventTypeId: "e1" })).toBe("event-type:e1");
  });
  it("reads the form's scope: the organization, or a kind with its id", () => {
    expect(parseWebhookTarget("organization")).toEqual({ kind: "organization" });
    expect(parseWebhookTarget("team:t1")).toEqual({ kind: "team", teamId: "t1" });
    expect(parseWebhookTarget("event-type:e1")).toEqual({ kind: "eventType", eventTypeId: "e1" });
    for (const value of ["", null, "team", "person", "event-type", "nobody:1"])
      expect(parseWebhookTarget(value)).toBeNull();
  });
  it("is nothing until a scope is picked (none is preselected)", () => {
    expect(targetFromFields("", "")).toBeNull();
    expect(targetFromFields(null, undefined)).toBeNull();
    expect(targetFromFields("team", "")).toBeNull();
    expect(targetFromFields("everyone", "x")).toBeNull();
    expect(targetFromFields("organization", "")).toEqual({ kind: "organization" });
    expect(targetFromFields("person", "u1")).toEqual({ kind: "person", userId: "u1" });
  });
});

describe("matchesFilter", () => {
  it("keeps everything without a filter", () => {
    expect(matchesFilter(org, null)).toBe(true);
  });
  it("keeps a kind, or one target of it", () => {
    expect(matchesFilter(sales, { kind: "team" })).toBe(true);
    expect(matchesFilter(sales, { kind: "team", id: "t1" })).toBe(true);
    expect(matchesFilter(sales, { kind: "team", id: "t2" })).toBe(false);
    expect(matchesFilter(ana, { kind: "team", id: "u1" })).toBe(false);
    expect(matchesFilter(org, { kind: "organization" })).toBe(true);
    expect(matchesFilter(intro, { kind: "eventType", id: "e1" })).toBe(true);
  });
});

describe("scopeText", () => {
  it("reads each scope as the Scope column shows it", () => {
    const t = tIn("en");
    expect(scopeText(org, t)).toBe("Organization");
    expect(scopeText(sales, t)).toBe("Team Sales");
    expect(scopeText(ana, t)).toBe("Ana Ruiz's bookings");
    expect(scopeText(intro, t)).toBe("Event type Intro call");
  });
  it("speaks German", () => {
    const t = tIn("de");
    expect(scopeText(org, t)).toBe("Organisation");
    expect(scopeText(ana, t)).toBe("Buchungen von Ana Ruiz");
    expect(scopeText(intro, t)).toBe("Ereignistyp Intro call");
  });
  it("reads a filter as its kind's plural or its one target", () => {
    const scopes = [org, sales, ana];
    expect(filterText({ kind: "team" }, scopes, tIn("en"), kindsIn("en"))).toBe("Teams");
    expect(filterText({ kind: "team", id: "t1" }, scopes, tIn("en"), kindsIn("en"))).toBe("Team Sales");
    expect(filterText({ kind: "team", id: "gone" }, scopes, tIn("en"), kindsIn("en"))).toBe("gone");
    expect(filterText({ kind: "eventType" }, scopes, tIn("de"), kindsIn("de"))).toBe("Ereignistypen");
  });
});

describe("countByKind", () => {
  it("counts the webhooks of each kind", () => {
    expect(countByKind([org, sales, { ...sales, teamId: "t2" }])).toEqual({
      organization: 1,
      team: 2,
      person: 0,
      eventType: 0,
    });
  });
});
