import { describe, expect, it } from "vitest";
import { NAV_ICONS } from "@/components/shell/nav-icons";
import { translator } from "@/lib/i18n/translator";
import type { Locale } from "@/lib/i18n/config";
import { buildNav, currentNode, isCurrent, isOpen, type NavInput, type NavKey, type NavNode, type NavSection } from "./nav";

const navText = (locale: Locale) => {
  const t = translator(locale, "shell");
  return (key: NavKey) => t(`nav.${key}`);
};
const build = (i: NavInput, locale: Locale = "en") => buildNav(i, navText(locale));

const member: NavInput = {
  counts: { upcoming: 5, unconfirmed: 1 },
  schedules: [{ id: "s1", name: "Working hours", isDefault: true }, { id: "s2", name: "Support hours", isDefault: false }],
  managedTeams: [],
  isAdmin: false,
  brokenCalendars: false,
};
const manager: NavInput = { ...member, managedTeams: [{ id: "t1", name: "Northwind" }, { id: "t2", name: "Contoso" }] };
const admin: NavInput = { ...member, isAdmin: true };

const at = (url: string) => { const u = new URL(url, "http://x"); return { pathname: u.pathname, search: u.searchParams }; };
const flat = (n: NavSection[]) => n.flatMap((s) => s.items.flatMap((i) => [i, ...(i.children ?? [])]));
const find = (label: string, n = build(member)): NavNode => {
  const hit = flat(n).find((x) => x.label === label);
  if (!hit) throw new Error(`no "${label}" in the menu`);
  return hit;
};
const labels = (n: NavSection[]) => n.map((s) => [s.label, s.items.map((i) => i.label)]);

describe("buildNav: the three menus", () => {
  it("gives a member one section: Home, Bookings, Event types, Availability, Calendars", () => {
    const nav = build(member);
    expect(labels(nav)).toEqual([[undefined, ["Home", "Bookings", "Event types", "Availability", "Calendars"]]]);
    expect(flat(nav).map((n) => n.label)).not.toEqual(expect.arrayContaining(["Teams"]));
    expect(flat(nav).some((n) => ["Integrations", "Webhooks", "Connected apps", "Administration", "Settings"].includes(n.label))).toBe(false);
  });
  it("adds Teams at the foot of the first section for a manager, with the teams they manage", () => {
    const nav = build(manager);
    expect(labels(nav)).toEqual([[undefined, ["Home", "Bookings", "Event types", "Availability", "Calendars", "Teams"]]]);
    const teams = find("Teams", nav);
    expect(teams.icon).toBe("teams");
    expect(teams.children!.map((c) => [c.label, c.href])).toEqual([["Northwind", "/teams/t1"], ["Contoso", "/teams/t2"]]);
    // The item opens the list of the teams they manage, and is current there.
    expect(teams.href).toBe("/teams");
    expect(isCurrent(teams, at("/teams"))).toBe(true);
  });
  it("gives an admin Administration with Teams, Users, Branding, Integrations and Security, and no Teams item of their own", () => {
    const nav = build(admin);
    expect(labels(nav)).toEqual([
      [undefined, ["Home", "Bookings", "Event types", "Availability", "Calendars"]],
      ["Administration", ["Teams", "Users", "Branding", "Integrations", "Security"]],
    ]);
    expect(nav[1].items.map((i) => [i.href, i.icon])).toEqual([
      ["/admin/teams", "teams"], ["/admin/users", "users"], ["/admin/branding", "branding"], ["/admin/integrations", "integrations"], ["/admin/security", "security"],
    ]);
    expect(labels(build({ ...admin, managedTeams: manager.managedTeams }))).toEqual(labels(nav));
  });
  it("draws no two places of one menu with the same glyph", () => {
    for (const nav of [build(admin), build(manager)]) {
      const items = nav.flatMap((s) => s.items);
      expect(items.every((i) => i.icon)).toBe(true);
      expect(new Set(items.map((i) => NAV_ICONS[i.icon!])).size).toBe(items.length);
    }
  });
});

describe("buildNav: the children", () => {
  it("keeps Bookings one item: no children, its count the Upcoming tab's (requests already in it), none at zero", () => {
    const bookings = find("Bookings");
    expect([bookings.href, bookings.icon, bookings.children]).toEqual(["/bookings", "bookings", undefined]);
    expect([bookings.count, bookings.countLabel]).toEqual([5, "upcoming"]);
    for (const label of ["Upcoming", "Unconfirmed", "Past", "Cancelled"]) expect(() => find(label)).toThrow();
    const none = find("Bookings", build({ ...member, counts: { upcoming: 0, unconfirmed: 0 } }));
    expect([none.count, none.countLabel]).toEqual([undefined, undefined]);
    expect(find("Bookings", build({ ...member, counts: { upcoming: 3, unconfirmed: 3 } })).count).toBe(3);
  });
  it("puts Routing forms under Event types", () => {
    expect(find("Event types").children!.map((c) => [c.label, c.href])).toEqual([["Routing forms", "/routing-forms"]]);
  });
  it("lists schedules (default marked) and the Troubleshooter under Availability", () => {
    expect(find("Availability").children!.map((c) => [c.label, c.href, c.mark])).toEqual([
      ["Working hours", "/availability/s1", "Default"], ["Support hours", "/availability/s2", undefined],
      ["Troubleshooter", "/availability/troubleshoot", undefined],
    ]);
  });
  it("links Calendars to its page and puts a dot on it when a connection is broken", () => {
    expect([find("Calendars").href, find("Calendars").icon, find("Calendars").dot]).toEqual(["/calendars", "calendars", undefined]);
    expect(find("Calendars", build({ ...member, brokenCalendars: true })).dot).toBe("A calendar needs attention");
  });
});

describe("buildNav in German", () => {
  it("translates the places and keeps the user's own names", () => {
    const de = flat(build(manager, "de"));
    const words = de.map((n) => n.label);
    expect(words).toEqual(expect.arrayContaining(["Übersicht", "Buchungen", "Terminarten", "Routing-Formulare", "Verfügbarkeit", "Kalender", "Teams", "Northwind", "Working hours"]));
    expect(words).not.toContain("Event types");
    expect(de.find((n) => n.label === "Working hours")?.mark).toBe("Standard");
    expect(de.find((n) => n.label === "Buchungen")?.countLabel).toBe("anstehend");
    const adminDe = build(admin, "de");
    expect(labels(adminDe)[1]).toEqual(["Verwaltung", ["Teams", "Benutzer", "Branding", "Integrationen", "Sicherheit"]]);
  });
});

describe("isCurrent and isOpen", () => {
  it("marks Bookings on every tab and filter of its page, and nowhere else", () => {
    for (const url of ["/bookings", "/bookings?tab=unconfirmed&booking=b1", "/bookings?tab=past&eventType=e1&from=2026-12-01", "/bookings?tab=nope"]) {
      expect(isCurrent(find("Bookings"), at(url))).toBe(true);
      expect(isOpen(find("Bookings"), at(url))).toBe(false);
    }
    expect(isCurrent(find("Bookings"), at("/home"))).toBe(false);
  });
  it("marks Routing forms on its pages under an open Event types, and Event types on its own", () => {
    for (const url of ["/routing-forms", "/routing-forms/f1?tab=responses", "/routing-forms/new"]) {
      expect(isCurrent(find("Routing forms"), at(url))).toBe(true);
      expect(isCurrent(find("Event types"), at(url))).toBe(false);
      expect(isOpen(find("Event types"), at(url))).toBe(true);
    }
    expect(isCurrent(find("Event types"), at("/event-types/e1"))).toBe(true);
    expect(isOpen(find("Event types"), at("/event-types"))).toBe(true);
    expect(isOpen(find("Event types"), at("/availability"))).toBe(false);
  });
  it("marks the default schedule on /availability and the Troubleshooter on its page", () => {
    expect(isCurrent(find("Working hours"), at("/availability"))).toBe(true);
    expect(isCurrent(find("Support hours"), at("/availability/s2"))).toBe(true);
    expect(isCurrent(find("Troubleshooter"), at("/availability/troubleshoot"))).toBe(true);
    expect(isCurrent(find("Availability"), at("/availability"))).toBe(false);
  });
  it("marks Calendars on its page", () => {
    expect(isCurrent(find("Calendars"), at("/calendars"))).toBe(true);
  });
  it("marks a manager's team on its pages, with Teams open and not itself current", () => {
    const nav = build(manager);
    expect(isCurrent(find("Northwind", nav), at("/teams/t1?tab=members"))).toBe(true);
    expect(isCurrent(find("Contoso", nav), at("/teams/t2/event-types/e1"))).toBe(true);
    expect(isCurrent(find("Teams", nav), at("/teams/t1"))).toBe(false);
    expect(isOpen(find("Teams", nav), at("/teams/t2"))).toBe(true);
    expect(isOpen(find("Teams", nav), at("/home"))).toBe(false);
  });
  it("marks Administration > Teams on the list and on every team's pages for an admin", () => {
    const nav = build(admin);
    for (const url of ["/admin/teams", "/teams/t1", "/teams/t1?tab=settings", "/teams/t1/event-types/e1"]) {
      expect(isCurrent(find("Teams", nav), at(url))).toBe(true);
    }
    expect(isCurrent(find("Teams", nav), at("/admin/users"))).toBe(false);
  });
  it("marks Users on a user's page, Branding on its tabs, Integrations on its tabs and items", () => {
    const nav = build(admin);
    expect(isCurrent(find("Users", nav), at("/admin/users/u1"))).toBe(true);
    expect(isCurrent(find("Branding", nav), at("/admin/branding?tab=theme"))).toBe(true);
    expect(isCurrent(find("Integrations", nav), at("/admin/integrations?tab=apps"))).toBe(true);
    expect(isCurrent(find("Integrations", nav), at("/admin/integrations/webhooks/new"))).toBe(true);
    expect(isCurrent(find("Security", nav), at("/admin/security?tab=audit"))).toBe(true);
  });
  it("names the place: Bookings for every tab, a child with its parent's icon", () => {
    const past = currentNode(build(member), at("/bookings?tab=past"))!;
    expect([past.node.label, past.node.icon, past.parent]).toEqual(["Bookings", "bookings", null]);
    const forms = currentNode(build(member), at("/routing-forms/f1"))!;
    expect([forms.node.label, forms.parent?.icon]).toEqual(["Routing forms", "event-types"]);
    const team = currentNode(build(admin), at("/teams/t1"))!;
    expect([team.node.label, team.node.icon, team.parent]).toEqual(["Teams", "teams", null]);
  });
});
