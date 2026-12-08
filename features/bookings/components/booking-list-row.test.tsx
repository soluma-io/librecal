import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import bookingsDe from "@/messages/de/bookings.json";
import bookingsEn from "@/messages/en/bookings.json";
import teamsDe from "@/messages/de/teams.json";
import teamsEn from "@/messages/en/teams.json";
import type { HostBooking } from "../server/service";
import { BookingListRow } from "./booking-list-row";
import { HostBookingDetails } from "./host-booking-row";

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
const html = (hosts: string[] | undefined, locale: "en" | "de" = "en", row: HostBooking = b) =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      timeZone="UTC"
      messages={locale === "en" ? { bookings: bookingsEn, teams: teamsEn } : { bookings: bookingsDe, teams: teamsDe }}
    >
      <BookingListRow b={row} href="/bookings?booking=u1" selected={false} prefs={{ ...prefs, locale }} now={START - 1} hosts={hosts} />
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

  it("shows the payment as a chip: paid with the amount, refunded, partly refunded, awaiting payment (PAY-005)", () => {
    const pay = (patch: Partial<NonNullable<HostBooking["payment"]>>) =>
      ({ ...b, payment: { amount: 5000, currency: "EUR", status: "paid", refundedAmount: 0, ...patch } }) as HostBooking;
    expect(html(undefined, "en", pay({}))).toContain("Paid €50.00");
    expect(html(undefined, "de", pay({}))).toContain("Bezahlt 50,00\u00a0€");
    expect(html(undefined, "en", pay({ status: "refunded", refundedAmount: 5000 }))).toContain(">Refunded<");
    expect(html(undefined, "en", pay({ status: "partially_refunded", refundedAmount: 1000 }))).toContain(">Partly refunded<");
    expect(html(undefined, "en", pay({ status: "pending" }))).toContain(">Awaiting payment<");
    expect(html(undefined, "en", pay({ status: "expired" }))).not.toContain("payment");
    expect(html(undefined)).not.toContain("Paid");
  });

  it("marks a booking that still awaits payment, as Upcoming lists it (PAY-003)", () => {
    const unpaid = { ...b, status: "awaiting_payment", payment: { amount: 5000, currency: "EUR", status: "pending", refundedAmount: 0 } } as HostBooking;
    expect(html(undefined, "en", unpaid)).toContain(">Awaiting payment<");
    expect(html(undefined, "de", unpaid)).toContain(">Zahlung ausstehend<");
    // Neither a request to decide nor a new time asked for.
    expect(html(undefined, "en", { ...unpaid, rescheduleRequestedAt: new Date(START - 60_000) } as HostBooking)).not.toMatch(/Needs confirmation|New time requested/);
  });

  it("adds a Payment line to the booking sheet with the amount and the refund", () => {
    const row = { ...b, responses: {}, source: "web", utm: null, notes: null, payment: { amount: 5000, currency: "EUR", status: "partially_refunded", refundedAmount: 2000 } } as unknown as HostBooking;
    const sheet = (locale: "en" | "de") =>
      renderToStaticMarkup(
        <NextIntlClientProvider locale={locale} timeZone="UTC" messages={{ bookings: locale === "en" ? bookingsEn : bookingsDe }}>
          <HostBookingDetails b={row} prefs={{ ...prefs, locale }} />
        </NextIntlClientProvider>,
      );
    expect(sheet("en")).toMatch(/Payment<span class="sr-only">: <\/span><\/dt><dd[^>]*>€50.00 paid, €20.00 refunded<\/dd>/);
    expect(sheet("de")).toContain("50,00\u00a0€ bezahlt, 20,00\u00a0€ erstattet");
  });
});
