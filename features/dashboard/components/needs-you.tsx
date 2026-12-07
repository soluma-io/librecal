"use client";

import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { respondToInvitationAction } from "@/features/teams/server/actions";
import { idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { NeedsRow, ROW_ACTION_CLASS } from "./needs-row";

export type HomeInvitation = {
  id: string;
  teamName: string;
  inviterName: string | null;
  /** Already in the person's language and zone. */
  until: string;
};

/**
 * Home's "Needs you": the rows the page passes in (requests to confirm, calendars to connect
 * again, set-up steps not done yet), then a row per team invitation with Accept and Decline. An
 * answered invitation leaves the list and one quiet line says what happened. With nothing to do,
 * one quiet line instead of the list.
 *
 * The section stays mounted while the page refreshes after an answer, so that line survives it.
 */
export function NeedsYou({
  rows,
  count,
  invitations,
  unverified = 0,
}: {
  /** The server's rows, as `<li>`s. */
  rows: ReactNode;
  /** How many of `rows` there are. */
  count: number;
  invitations: HomeInvitation[];
  /** Invitations to an address this account has not verified: counted only, never shown. */
  unverified?: number;
}) {
  const t = useTranslations("shell.home.needs");
  const ti = useTranslations("teamMembers.home");
  const st = useServerText();
  const [busy, startTransition] = useTransition();
  const [said, setSaid] = useState<{ tone: "status" | "alert"; text: string } | null>(null);
  const empty = count === 0 && invitations.length === 0 && unverified === 0;

  const answer = (invitation: HomeInvitation, accept: boolean) =>
    startTransition(async () => {
      const result = await respondToInvitationAction(invitation.id, accept, idle);
      if (result.status === "error") setSaid({ tone: "alert", text: st(result.message) ?? ti("failed") });
      else setSaid({ tone: "status", text: accept ? ti("joined", { team: invitation.teamName }) : ti("declined", { team: invitation.teamName }) });
    });

  return (
    <section aria-labelledby="needs-title" data-home="needs" className="flex flex-col">
      <h2 id="needs-title" className="flex h-8 items-center text-[13px] font-semibold">
        {t("title")}
      </h2>
      {said && (
        <p role={said.tone} className={said.tone === "alert" ? "pb-2 text-[13px] text-destructive" : "pb-2 text-[13px] text-muted-foreground"}>
          {said.text}
        </p>
      )}
      {empty ? (
        <p className="border-t border-border px-2 py-3 text-[13px] text-muted-foreground">{t("nothing")}</p>
      ) : (
        <ul className="border-t border-border">
          {rows}
          {invitations.map((i) => (
            <NeedsRow
              key={i.id}
              id="invitation"
              title={t("invitation", { team: i.teamName })}
              subline={i.inviterName ? ti("invitedBy", { inviter: i.inviterName, date: i.until }) : ti("openUntil", { date: i.until })}
              action={
                <>
                  <Button type="button" variant="outline" disabled={busy} className={ROW_ACTION_CLASS} onClick={() => answer(i, false)} aria-label={ti("declineFor", { team: i.teamName })}>
                    <X aria-hidden />
                    {ti("decline")}
                  </Button>
                  <Button type="button" disabled={busy} className={ROW_ACTION_CLASS} onClick={() => answer(i, true)} aria-label={ti("acceptFor", { team: i.teamName })}>
                    <Check aria-hidden />
                    {ti("accept")}
                  </Button>
                </>
              }
            />
          ))}
          {unverified > 0 && <NeedsRow id="invitation-unverified" title={ti("title")} subline={ti("verifyFirst", { count: unverified })} />}
        </ul>
      )}
    </section>
  );
}
