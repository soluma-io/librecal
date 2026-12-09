import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "@/lib/i18n/messages";
import type { HostBooking } from "../server/service";
import { BookingSheet } from "./booking-sheet";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/bookings",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../server/host-actions", () => ({ hostCancelAction: vi.fn(), requestRescheduleAction: vi.fn() }));
vi.mock("../server/team-actions", () => ({ teamAdminCancelAction: vi.fn() }));
vi.mock("../server/decision-actions", () => ({ decideBookingAction: vi.fn(), decideBySignatureAction: vi.fn(), noShowAction: vi.fn() }));
vi.mock("../server/reassign-actions", () => ({ reassignAction: vi.fn(), loadReassignCandidates: vi.fn() }));
vi.mock("@/features/payments/server/actions", () => ({ markPaymentReviewedAction: vi.fn() }));

const START = Date.parse("2026-10-05T09:00:00Z");
const b = {
  id: "b1",
  uid: "u1",
  title: "Intro between Hana and Bob",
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
  canRequestReschedule: true,
  hostReasonRequired: false,
  hostNoShow: false,
  organizerId: "h1",
  payment: null,
  responses: {},
  attendees: [{ id: "a1", name: "Bob Booker", email: "bob@example.com", isGuest: false, noShow: false }],
} as unknown as HostBooking;

const render = (locale: "en" | "de" = "en") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} timeZone="UTC" messages={MESSAGES[locale]}>
      <BookingSheet b={b} tab="upcoming" prefs={{ locale, timeZone: "UTC", hour12: false }} now={START - 60_000} closeHref="/bookings?booking=none" defaultOpen={false} viewerId="h1" />
    </NextIntlClientProvider>,
  );
const footer = (html: string) => {
  const at = html.indexOf('data-shell="sheet-foot"');
  expect(at, "the sheet has a footer").toBeGreaterThanOrEqual(0);
  return html.slice(at);
};
const dismiss = (html: string) => footer(html).match(/<a[^>]*data-sheet-cancel[^>]*>([^<]*)<\/a>/);

describe("BookingSheet footer", () => {
  it("closes with Close, never a bare Cancel that reads as cancelling the booking", () => {
    const html = render();
    expect(dismiss(html)?.[0]).toContain('href="/bookings?booking=none"');
    expect(dismiss(html)?.[1]).toBe("Close");
    expect(footer(html)).not.toMatch(/>Cancel</);
    // Cancelling the booking stays in the ⋮ (Cancel booking, with its dialog).
    expect(footer(html)).toContain('aria-label="More actions"');
  });

  it("says Schließen in German", () => {
    expect(dismiss(render("de"))?.[1]).toBe("Schließen");
  });
});
