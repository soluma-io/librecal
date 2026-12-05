"use client";

import { Check, MailPlus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { type ActionState, idle } from "@/lib/actions";
import { initials } from "../overview";
import { respondToInvitationAction } from "../server/actions";
import { RolePill } from "./team-cards";
import type { TeamRole } from "../roles";

export type Invitation = { id: string; teamName: string; role: TeamRole; inviterName: string | null; expires: string };

const FORM_ID = "invitation-form";
const ROW = "grid items-center gap-x-3 px-2 grid-cols-[32px_minmax(0,1fr)_auto_28px]";

const article = (role: string) => (role === "admin" || role === "owner" ? "an" : "a");

/** The invitation's sheet: who invited you, as what; "Accept" in the footer, Decline in its ⋮. */
function InvitationSheet({ invitation, closeHref }: { invitation: Invitation; closeHref: string }) {
  const [acceptState, accept, accepting] = useActionState<ActionState>(respondToInvitationAction.bind(null, invitation.id, true), idle);
  const [declineState, decline] = useActionState<ActionState>(respondToInvitationAction.bind(null, invitation.id, false), idle);
  const [declining, startTransition] = useTransition();
  const router = useRouter();
  // A declined invitation is gone from the list, so its sheet closes.
  useEffect(() => {
    if (declineState.status === "success") router.replace(closeHref, { scroll: false });
  }, [declineState, closeHref, router]);
  const state = acceptState.message ? acceptState : declineState;
  return (
    <ShellSheet
      icon={MailPlus}
      title="Invitation"
      closeHref={closeHref}
      footer={{
        menu: (
          <RowMenu label="Invitation">
            <DropdownMenuItem variant="destructive" disabled={declining || accepting} onSelect={() => startTransition(() => decline())}>
              <X aria-hidden />
              Decline
            </DropdownMenuItem>
          </RowMenu>
        ),
        action: <SheetAction form={FORM_ID}>Accept</SheetAction>,
      }}
    >
      <form id={FORM_ID} action={accept} className="flex flex-col gap-4">
        <p className="text-sm">
          {invitation.inviterName ? (
            <>
              <strong className="font-semibold">{invitation.inviterName}</strong> invited you to join{" "}
            </>
          ) : (
            "You’re invited to join "
          )}
          <strong className="font-semibold">{invitation.teamName}</strong> as {article(invitation.role)} {invitation.role}.
        </p>
        <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Team</dt>
          <dd>{invitation.teamName}</dd>
          <dt className="text-muted-foreground">Role</dt>
          <dd>
            <RolePill role={invitation.role} />
          </dd>
          <dt className="text-muted-foreground">Open until</dt>
          <dd className="tabular-nums">{invitation.expires}</dd>
        </dl>
        {state.message && (
          <Alert variant={state.status === "error" ? "destructive" : "success"}>
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        )}
      </form>
    </ShellSheet>
  );
}

/**
 * Invitations addressed to the signed-in user (TEAM-002): bare rows under a group label. A row opens
 * its sheet (`invite=<id>` in the URL, back on `base` when closed); its ⋮ declines.
 */
export function InvitationsList({ invitations, base, openId }: { invitations: Invitation[]; base: string; openId?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  if (!invitations.length) return null;
  const join = base.includes("?") ? "&" : "?";
  const open = invitations.find((i) => i.id === openId);
  return (
    <section aria-label="Invitations" className="flex flex-col">
      <h2 className="flex h-8 items-center gap-1.5 text-xs font-medium text-muted-foreground">
        Invitations <span className="tabular-nums">{invitations.length}</span>
      </h2>
      {error && (
        <p role="alert" className="py-1 text-xs text-destructive">
          {error}
        </p>
      )}
      <ul>
        {invitations.map((i) => (
          <li key={i.id} className={`${ROW} min-h-14 border-b border-border py-2`}>
            <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-muted text-xs font-medium">
              {initials(i.inviterName ?? i.teamName)}
            </span>
            <Link href={`${base}${join}invite=${i.id}`} scroll={false} className="flex min-w-0 flex-col hover:underline">
              <span className="truncate text-sm font-medium">{i.teamName}</span>
              <span className="truncate text-xs text-muted-foreground">
                {i.inviterName ? `${i.inviterName} invited you` : "You’re invited"} as {article(i.role)} {i.role}
              </span>
            </Link>
            <RolePill role={i.role} />
            <RowMenu label={`invitation to ${i.teamName}`}>
              <DropdownMenuItem asChild>
                <Link href={`${base}${join}invite=${i.id}`} scroll={false}>
                  <Check aria-hidden />
                  Review
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                disabled={busy}
                onSelect={() =>
                  startTransition(async () => {
                    const result = await respondToInvitationAction(i.id, false, idle);
                    setError(result.status === "error" ? (result.message ?? "Couldn’t decline the invitation.") : null);
                  })
                }
              >
                <X aria-hidden />
                Decline
              </DropdownMenuItem>
            </RowMenu>
          </li>
        ))}
      </ul>
      {open && <InvitationSheet key={open.id} invitation={open} closeHref={base} />}
    </section>
  );
}
