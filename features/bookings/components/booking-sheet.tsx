"use client";

import { CalendarDays } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { meetingJoinUrl } from "@/features/dashboard/overview";
import type { FormatPrefs } from "@/lib/format";
import type { BookingTab, HostBooking } from "../server/service";
import { AcceptAction } from "./decision-form";
import { BookingMenu } from "./host-booking-actions";
import { HostBookingDetails } from "./host-booking-row";

/**
 * One booking beside the list (`/bookings?booking=<uid>`): its details in the body, and in the
 * footer the one action that fits (Accept a request, or Join the call) with a ⋮ for the rest.
 */
export function BookingSheet({
  b,
  tab,
  prefs,
  now,
  closeHref,
  defaultOpen,
}: {
  b: HostBooking;
  tab: BookingTab;
  prefs: FormatPrefs;
  now: number;
  closeHref: string;
  defaultOpen: boolean;
}) {
  const t = useTranslations("bookings");
  const [sent, setSent] = useState<string | null>(null);
  const primary = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  const invitee = { name: primary?.name ?? t("row.invitee"), email: primary?.email ?? "" };
  const live = b.endAt.getTime() > now;
  const decidable = b.status === "pending" && live && (tab === "upcoming" || tab === "unconfirmed");
  const joinUrl = b.status === "accepted" && live ? meetingJoinUrl(b.locationValue) : null;
  const upcomingAccepted = tab === "upcoming" && b.status === "accepted";
  const reschedule = upcomingAccepted && b.canRequestReschedule && Boolean(primary);
  const noShow = tab === "past" && b.status === "accepted";

  const menuItems = decidable || reschedule || upcomingAccepted || noShow;
  const action = decidable ? (
    <AcceptAction bookingId={b.id} />
  ) : joinUrl ? (
    <SheetAction type="button" onClick={() => window.open(joinUrl, "_blank", "noopener,noreferrer")}>
      {t("sheet.joinCall")}
    </SheetAction>
  ) : undefined;
  const menu = menuItems ? (
    <BookingMenu
      bookingId={b.id}
      invitee={invitee}
      decline={decidable}
      reschedule={reschedule}
      cancel={upcomingAccepted}
      noShow={
        noShow
          ? { host: { noShow: b.hostNoShow }, attendees: b.attendees.map((a) => ({ id: a.id, label: a.isGuest ? a.email : a.name, noShow: a.noShow })) }
          : undefined
      }
      onSent={setSent}
    />
  ) : undefined;

  return (
    <ShellSheet
      icon={CalendarDays}
      title={b.title}
      closeHref={closeHref}
      defaultOpen={defaultOpen}
      footer={action || menu ? { action, menu } : undefined}
    >
      {sent && (
        <Alert variant="success" className="mb-4">
          <AlertDescription>{sent}</AlertDescription>
        </Alert>
      )}
      <HostBookingDetails b={b} prefs={prefs} />
    </ShellSheet>
  );
}
