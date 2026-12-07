import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import bookingsDe from "@/messages/de/bookings.json";
import bookingsEn from "@/messages/en/bookings.json";
import teamsDe from "@/messages/de/teams.json";
import teamsEn from "@/messages/en/teams.json";
import type { HostBooking } from "../server/service";
import { BookingListRow } from "./booking-list-row";

const START = Date.parse("2026-10-05T09:00:00Z");
const b = {
  id: "b1",
  uid: "u1",
  title: "Intro",
  status: "accepted",
  startAt: new Date(START),
  endAt: new Date(START + 30 * 60_000),
  eventTitle: "Intro",
  teamName: null,
  locationKind: null,
  locationValue: null,
  rescheduleRequestedAt: null,
  recurringSeriesId: null,
  syncFailed: false,
  attendees: [{ id: "a1", name: "Booker", email: "booker@example.com", isGuest: false }],
} as unknown as HostBooking;

const prefs = { locale: "en", timeZone: "UTC", hour12: false };
const html = (hosts: string[] | undefined, locale: "en" | "de" = "en") =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      timeZone="UTC"
      messages={locale === "en" ? { bookings: bookingsEn, teams: teamsEn } : { bookings: bookingsDe, teams: teamsDe }}
    >
      <BookingListRow b={b} href="/bookings?booking=u1" selected={false} prefs={{ ...prefs, locale }} now={START - 1} hosts={hosts} />
    </NextIntlClientProvider>,
  );

describe("BookingListRow", () => {
  it("names the hosts in a quiet line in a team's view of every host", () => {
    expect(html(["Cy", "Dee"])).toContain('<span class="truncate text-xs text-muted-foreground">Hosted by Cy, Dee</span>');
    expect(html(["Cy"], "de")).toContain("Gastgeber: Cy");
  });

  it("names no host in the person's own list", () => {
    expect(html(undefined)).not.toContain("Hosted by");
  });
});
