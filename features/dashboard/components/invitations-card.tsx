"use client";

import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { respondToInvitationAction } from "@/features/teams/server/actions";
import { idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";

export type HomeInvitation = {
  id: string;
  teamName: string;
  inviterName: string | null;
  /** Already in the person's language and zone. */
  until: string;
};

/**
 * Home's card of team invitations addressed to the signed-in person: a row per team with who
 * invited them, how long it stays open, Accept and Decline. An answered row leaves the card, and
 * one quiet line says what happened; with nothing pending and nothing to say, there is no card.
 */
export function InvitationsCard({
  invitations,
  unverified = 0,
}: {
  invitations: HomeInvitation[];
  /** Invitations to an address this account has not verified: counted only, never shown. */
  unverified?: number;
}) {
  const t = useTranslations("teamMembers.home");
  const st = useServerText();
  const [busy, startTransition] = useTransition();
  const [said, setSaid] = useState<{ tone: "status" | "alert"; text: string } | null>(null);
  if (!invitations.length && !said && !unverified) return null;

  const answer = (invitation: HomeInvitation, accept: boolean) =>
    startTransition(async () => {
      const result = await respondToInvitationAction(invitation.id, accept, idle);
      if (result.status === "error") setSaid({ tone: "alert", text: st(result.message) ?? t("failed") });
      else setSaid({ tone: "status", text: accept ? t("joined", { team: invitation.teamName }) : t("declined", { team: invitation.teamName }) });
    });

  return (
    <section aria-labelledby="invitations-title" className="flex flex-col">
      <h2 id="invitations-title" className="text-sm font-semibold">
        {t("title")}
      </h2>
      {invitations.length > 0 && <p className="text-xs text-muted-foreground">{t("description", { count: invitations.length })}</p>}
      {unverified > 0 && <p className="pt-1 text-sm text-muted-foreground">{t("verifyFirst", { count: unverified })}</p>}
      {said && (
        <p role={said.tone} className={said.tone === "alert" ? "pt-2 text-sm text-destructive" : "pt-2 text-sm text-muted-foreground"}>
          {said.text}
        </p>
      )}
      {invitations.length > 0 && (
        <ul className="mt-2 border-t border-border">
          {invitations.map((i) => (
            <li key={i.id} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-2 py-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium" title={i.teamName}>
                  {i.teamName}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {i.inviterName ? t("invitedBy", { inviter: i.inviterName, date: i.until }) : t("openUntil", { date: i.until })}
                </span>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button type="button" variant="outline" disabled={busy} onClick={() => answer(i, false)} aria-label={t("declineFor", { team: i.teamName })}>
                  <X aria-hidden />
                  {t("decline")}
                </Button>
                <Button type="button" disabled={busy} onClick={() => answer(i, true)} aria-label={t("acceptFor", { team: i.teamName })}>
                  <Check aria-hidden />
                  {t("accept")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
