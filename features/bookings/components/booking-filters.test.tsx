import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import bookingsDe from "@/messages/de/bookings.json";
import bookingsEn from "@/messages/en/bookings.json";
import uiDe from "@/messages/de/ui.json";
import uiEn from "@/messages/en/ui.json";
import {
  appliedCount,
  BookingFilterButton,
  BookingFilterChips,
  BookingFilterFields,
  type BookingFilterProps,
  bookingsUrl,
  withTeam,
} from "./booking-filters";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const html = (node: React.ReactNode, locale: "en" | "de" = "en") =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      timeZone="UTC"
      messages={locale === "en" ? { bookings: bookingsEn, ui: uiEn } : { bookings: bookingsDe, ui: uiDe }}
    >
      {node}
    </NextIntlClientProvider>,
  );
/** The text a reader gets, tags gone. */
const text = (out: string) => out.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const base: BookingFilterProps = {
  values: { tab: "past" },
  eventTypes: [{ id: "e1", title: "Intro call" }, { id: "e2", title: "Onboarding" }],
  teams: [{ id: "t1", name: "Northwind" }],
};
const withValues = (values: Partial<BookingFilterProps["values"]>): BookingFilterProps => ({
  ...base,
  values: { ...base.values, ...values },
});
const all = withValues({ eventType: "e2", team: "personal", from: "2026-09-29", to: "2026-10-12" });

describe("bookingsUrl and appliedCount", () => {
  it("keeps the address the page reads: the tab, then each filter that is set", () => {
    expect(bookingsUrl({ tab: "upcoming" })).toBe("/bookings?tab=upcoming");
    expect(bookingsUrl(all.values)).toBe("/bookings?tab=past&eventType=e2&team=personal&from=2026-09-29&to=2026-10-12");
  });
  it("counts the event type, the team and the date range as one each", () => {
    expect(appliedCount({ tab: "past" })).toBe(0);
    expect(appliedCount({ tab: "past", from: "2026-09-29" })).toBe(1);
    expect(appliedCount(all.values)).toBe(3);
  });
});

describe("withTeam", () => {
  it("drops the event type when the team changes, since each view offers its own types", () => {
    const values = { tab: "past", eventType: "e2", team: "t1", from: "2026-09-29" };
    expect(withTeam(values, "t2")).toEqual({ tab: "past", team: "t2", eventType: undefined, from: "2026-09-29" });
    expect(withTeam(values, undefined)).toEqual({ tab: "past", team: undefined, eventType: undefined, from: "2026-09-29" });
    expect(withTeam(values, "t1")).toBe(values);
  });
  it("clears the team chip without the event type picked in that team's view", () => {
    const out = html(<BookingFilterChips {...withValues({ eventType: "e1", team: "t1" })} />).replaceAll("&amp;", "&");
    expect(out).toContain('href="/bookings?tab=past"');
    expect(out).toContain('href="/bookings?tab=past&team=t1"');
  });
});

describe("BookingFilterButton", () => {
  it("reads Filter with its icon and no number while nothing is set", () => {
    const out = html(<BookingFilterButton {...base} />);
    expect(out).toContain('aria-label="Filter"');
    expect(out).toContain("lucide-funnel");
    expect(text(out)).toBe("Filter");
    expect(out).not.toContain("tabular-nums");
  });
  it("shows the number set, and names it for a screen reader", () => {
    const out = html(<BookingFilterButton {...withValues({ eventType: "e1", from: "2026-09-29" })} />);
    expect(out).toContain('aria-label="Filter, 2 applied"');
    expect(out).toMatch(/tabular-nums[^"]*">2</);
    expect(html(<BookingFilterButton {...all} />, "de")).toContain('aria-label="Filter, 3 aktiv"');
  });
  it("is icon only on a phone: the word stays for screen readers", () => {
    expect(html(<BookingFilterButton {...base} />)).toMatch(/<span class="max-medium:sr-only">Filter<\/span>/);
  });
  it("is a quiet ghost button that opens a popover, not a row of labelled filters", () => {
    const out = html(<BookingFilterButton {...all} />);
    expect(out).toContain('aria-haspopup="dialog"');
    expect(out).toContain("text-muted-foreground");
    expect(text(out)).not.toMatch(/Event type|Team|Date|Intro call/);
  });
});

describe("BookingFilterChips", () => {
  it("draws nothing while no filter is set", () => {
    expect(html(<BookingFilterChips {...base} />)).toBe("");
  });
  it("shows each filter in use as Name: value with an X that clears only it", () => {
    const out = html(<BookingFilterChips {...all} />);
    const chips = [...out.matchAll(/data-shell="view-chip"[^>]*>([^<]*)<a [^>]*href="([^"]*)"/g)].map((m) => [m[1], m[2].replaceAll("&amp;", "&")]);
    expect(chips).toEqual([
      ["Event type: Onboarding", "/bookings?tab=past&team=personal&from=2026-09-29&to=2026-10-12"],
      // The team's X also drops the event type: it was picked from that view's list (see withTeam).
      ["Team: Personal only", "/bookings?tab=past&from=2026-09-29&to=2026-10-12"],
      ["Date: Sep 29 – Oct 12, 2026", "/bookings?tab=past&eventType=e2&team=personal"],
    ]);
  });
  it("names a team, a single day and an open range", () => {
    expect(html(<BookingFilterChips {...withValues({ team: "t1" })} />)).toContain("Team: Northwind");
    expect(html(<BookingFilterChips {...withValues({ from: "2026-09-29", to: "2026-09-29" })} />)).toContain("Date: Sep 29, 2026");
    expect(html(<BookingFilterChips {...withValues({ from: "2026-09-29" })} />)).toContain("Date: From Sep 29, 2026");
    expect(html(<BookingFilterChips {...withValues({ to: "2026-10-12" })} />)).toContain("Date: Until Oct 12, 2026");
  });
  it("says a team the person runs lists all hosts, in English and German", () => {
    const runs = { ...withValues({ team: "t1" }), teams: [{ id: "t1", name: "Northwind", allHosts: true }] };
    expect(text(html(<BookingFilterChips {...runs} />))).toContain("Team: Northwind, all hosts");
    expect(text(html(<BookingFilterChips {...runs} />, "de"))).toContain("Team: Northwind, alle Gastgeber");
  });
  it("says Unknown for an event type or team that is not in the lists", () => {
    const out = html(<BookingFilterChips {...withValues({ eventType: "gone", team: "gone" })} />);
    expect(out).toContain("Event type: Unknown");
    expect(out).toContain("Team: Unknown");
  });
  it("ends with + Add filter and Reset, which keeps the tab and drops every filter", () => {
    const out = html(<BookingFilterChips {...all} />);
    expect(out).toMatch(/<button type="button" class="[^"]*"[^>]*aria-haspopup="dialog"[^>]*>.*Add filter<\/button>/);
    expect(out).toMatch(/<a [^>]*href="\/bookings\?tab=past"[^>]*>Reset<\/a>/);
    expect(out.indexOf("Add filter")).toBeLessThan(out.indexOf("Reset"));
  });
  it("reads in German", () => {
    const out = text(html(<BookingFilterChips {...all} />, "de"));
    expect(out).toContain("Terminart: Onboarding");
    expect(out).toContain("Team: Nur persönlich");
    expect(out).toContain("Datum: 29. Sept. bis 12. Okt. 2026");
    expect(out).toContain("Filter hinzufügen");
    expect(out).toContain("Zurücksetzen");
  });
});

describe("BookingFilterFields", () => {
  it("holds the three filters of the list, labelled, the date as Any while unset", () => {
    const out = html(<BookingFilterFields {...base} go={() => {}} />);
    expect(out).toMatch(/<label for="filter-event-type"[^>]*>Event type<\/label>/);
    expect(out).toMatch(/<label for="filter-team"[^>]*>Team<\/label>/);
    expect(out).toContain('id="filter-dates"');
    expect(text(out)).toMatch(/Date Any$/);
  });
  it("leaves Team out for a host in no team, and shows a set date range", () => {
    const out = html(<BookingFilterFields {...withValues({ from: "2026-09-29", to: "2026-10-12" })} teams={[]} go={() => {}} />);
    expect(out).not.toContain("filter-team");
    expect(text(out)).toMatch(/Date Sep 29 – Oct 12, 2026$/);
  });
});
