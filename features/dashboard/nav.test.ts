import { describe, expect, it } from "vitest";
import { translator } from "@/lib/i18n/translator";
import type { Locale } from "@/lib/i18n/config";
import { buildNav, currentNode, isCurrent, isOpen, type NavInput, type NavKey } from "./nav";

const navText = (locale: Locale) => {
  const t = translator(locale, "shell");
  return (key: NavKey) => t(`nav.${key}`);
};
const build = (i: NavInput, locale: Locale = "en") => buildNav(i, navText(locale));

const input = {
  counts: { upcoming: 5, unconfirmed: 1 },
  schedules: [{ id: "s1", name: "Working hours", isDefault: true }, { id: "s2", name: "Support hours", isDefault: false }],
  teams: [{ id: "t1", name: "Northwind" }],
  invitations: 1,
  forms: [{ id: "f1", name: "Project intake", responses: 42 }],
  isAdmin: false,
  brokenCalendars: false,
};
const at = (url: string) => { const u = new URL(url, "http://x"); return { pathname: u.pathname, search: u.searchParams }; };
const flat = (n = build(input)) => n.flatMap((s) => s.items.flatMap((i) => [i, ...(i.children ?? [])]));
const find = (label: string, n = build(input)) => flat(n).find((x) => x.label === label)!;

describe("buildNav", () => {
  it("has the six places, then Integrations, then Administration for admins only; no Settings, no Rooms", () => {
    const nav = build(input);
    expect(nav[0].items.map((i) => i.label)).toEqual(["Home", "Bookings", "Event types", "Availability", "Teams", "Routing forms"]);
    expect(nav.map((s) => s.label)).toEqual([undefined, "Integrations"]);
    expect(nav[1].items.map((i) => i.label)).toEqual(["Calendars", "Webhooks", "Connected apps"]);
    const admin = build({ ...input, isAdmin: true });
    expect(admin.at(-1)!.label).toBe("Administration");
    expect(admin.at(-1)!.items.map((i) => i.label)).toEqual(["Users", "Branding"]);
    expect(flat(admin).some((n) => n.label === "Settings" || n.label === "Rooms")).toBe(false);
  });
  it("puts the booking tabs under Bookings with counts, leaving zero counts out", () => {
    expect(find("Bookings").children!.map((c) => [c.label, c.href, c.count])).toEqual([
      ["Upcoming", "/bookings?tab=upcoming", 5], ["Unconfirmed", "/bookings?tab=unconfirmed", 1],
      ["Past", "/bookings?tab=past", undefined], ["Cancelled", "/bookings?tab=cancelled", undefined],
    ]);
    const none = build({ ...input, counts: { upcoming: 0, unconfirmed: 0 } });
    expect(find("Bookings", none).children!.every((c) => c.count === undefined)).toBe(true);
  });
  it("lists schedules (default marked) and the Troubleshooter under Availability", () => {
    expect(find("Availability").children!.map((c) => [c.label, c.href, c.mark])).toEqual([
      ["Working hours", "/availability/s1", "Default"], ["Support hours", "/availability/s2", undefined],
      ["Troubleshooter", "/availability/troubleshoot", undefined],
    ]);
  });
  it("lists teams and, when there are any, Invitations under Teams; forms with responses under Routing forms", () => {
    expect(find("Teams").children!.map((c) => [c.label, c.href, c.count])).toEqual([
      ["Northwind", "/teams/t1", undefined], ["Invitations", "/teams?tab=invitations", 1],
    ]);
    expect(find("Teams", build({ ...input, invitations: 0 })).children!.map((c) => c.label)).toEqual(["Northwind"]);
    expect(find("Routing forms").children).toEqual([{ href: "/routing-forms/f1", label: "Project intake", count: 42, countLabel: "responses" }]);
  });
  it("puts a dot on Calendars when a connection is broken", () => {
    expect(find("Calendars").dot).toBeUndefined();
    expect(find("Calendars", build({ ...input, brokenCalendars: true })).dot).toBe("A calendar needs attention");
  });
});

describe("buildNav in German", () => {
  it("translates the places and keeps the user's own names", () => {
    const flatDe = build(input, "de").flatMap((s) => s.items.flatMap((i) => [i, ...(i.children ?? [])]));
    const labels = flatDe.map((n) => n.label);
    expect(labels).toEqual(expect.arrayContaining(["Übersicht", "Buchungen", "Terminarten", "Verfügbarkeit", "Anstehend", "Northwind", "Working hours"]));
    expect(labels).not.toContain("Event types");
    expect(flatDe.find((n) => n.label === "Working hours")?.mark).toBe("Standard");
    expect(flatDe.find((n) => n.label === "Unconfirmed" || n.label === "Unbestätigt")?.countLabel).toBe("warten auf Bestätigung");
  });
});

describe("isCurrent and isOpen", () => {
  it("marks the tab child on /bookings, the parent when the tab is unknown", () => {
    expect(isCurrent(find("Upcoming"), at("/bookings"))).toBe(true);
    expect(isCurrent(find("Unconfirmed"), at("/bookings?tab=unconfirmed&booking=b1"))).toBe(true);
    expect(isCurrent(find("Bookings"), at("/bookings"))).toBe(false);
    expect(isCurrent(find("Bookings"), at("/bookings?tab=nope"))).toBe(true);
  });
  it("marks the default schedule on /availability and the Troubleshooter on its page", () => {
    expect(isCurrent(find("Working hours"), at("/availability"))).toBe(true);
    expect(isCurrent(find("Support hours"), at("/availability/s2"))).toBe(true);
    expect(isCurrent(find("Troubleshooter"), at("/availability/troubleshoot"))).toBe(true);
    expect(isCurrent(find("Availability"), at("/availability"))).toBe(false);
  });
  it("marks a team on its pages, Invitations on its tab, Teams on the index", () => {
    expect(isCurrent(find("Northwind"), at("/teams/t1?tab=members"))).toBe(true);
    expect(isCurrent(find("Invitations"), at("/teams?tab=invitations"))).toBe(true);
    expect(isCurrent(find("Teams"), at("/teams"))).toBe(true);
  });
  it("marks Users on a user's page and Branding on each of its tabs", () => {
    const admin = build({ ...input, isAdmin: true });
    expect(isCurrent(find("Users", admin), at("/admin/users"))).toBe(true);
    expect(isCurrent(find("Users", admin), at("/admin/users/u1"))).toBe(true);
    expect(isCurrent(find("Branding", admin), at("/admin/branding?tab=theme"))).toBe(true);
  });
  it("opens a parent's children only on that parent's pages", () => {
    expect(isOpen(find("Bookings"), at("/bookings?tab=past"))).toBe(true);
    expect(isOpen(find("Bookings"), at("/teams/t1"))).toBe(false);
    expect(isOpen(find("Teams"), at("/teams"))).toBe(true);
    expect(isOpen(find("Availability"), at("/event-types"))).toBe(false);
  });
  it("names the place: a child with its parent's icon", () => {
    const hit = currentNode(build(input), at("/bookings?tab=past"))!;
    expect([hit.node.label, hit.parent?.icon]).toEqual(["Past", "bookings"]);
  });
});
