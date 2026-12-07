"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { DropdownMenuCheckboxItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useServerText } from "@/lib/i18n/server-text-client";
import { noShowAction } from "../server/decision-actions";

export type NoShowPerson = { id: string; label: string; noShow: boolean };

/**
 * BKG-013: one checkable ⋮ item per person (the host, then each attendee) of a past booking;
 * checking marks that person as a no-show. A failure shows as a line under the items.
 * `host.name`: someone else hosts it (a team's view); `teamId`: the mark goes through the team's right.
 */
export function NoShowItems({
  bookingId,
  host,
  attendees,
  teamId,
}: {
  bookingId: string;
  host: { noShow: boolean; name?: string };
  attendees: NoShowPerson[];
  teamId?: string;
}) {
  const t = useTranslations("bookings.noShow");
  const st = useServerText();
  const [, startTransition] = useTransition();
  const hostLabel = host.name ? t("namedHost", { name: host.name }) : t("host");
  const people: NoShowPerson[] = [{ id: "host", label: hostLabel, noShow: host.noShow }, ...attendees];
  const [marks, setMarks] = useState<Record<string, boolean>>(() => Object.fromEntries(people.map((p) => [p.id, p.noShow])));
  const [error, setError] = useState<string | null>(null);

  const toggle = (target: string, noShow: boolean) => {
    setMarks((m) => ({ ...m, [target]: noShow }));
    startTransition(async () => {
      const result = await noShowAction({ bookingId, target, noShow, ...(teamId && { teamId }) });
      if (result.status === "error") {
        setMarks((m) => ({ ...m, [target]: !noShow }));
        setError(st(result.message) ?? t("failed"));
      } else setError(null);
    });
  };

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t("mark")}</DropdownMenuLabel>
      {people.map((p) => (
        <DropdownMenuCheckboxItem
          key={p.id}
          checked={marks[p.id]}
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={(checked) => toggle(p.id, checked === true)}
        >
          {t("person", { label: p.label })}
        </DropdownMenuCheckboxItem>
      ))}
      {error && <p role="alert" className="px-2 py-1.5 text-xs text-destructive">{error}</p>}
    </>
  );
}
