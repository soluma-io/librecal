"use client";

import { RotateCw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { ConfigCell, ConfigTable } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { RowMenu } from "@/components/overflow-menu";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { resendInvitationAction, revokeInvitationAction } from "../server/invite-actions";

export type PendingInstanceInvitation = {
  id: string;
  email: string;
  role: "user" | "admin";
  /** Already in the viewer's language. */
  invited: string;
  expired: boolean;
};

/** Email, Role, Invited, the ⋮; a phone keeps Email and the ⋮. */
const GRID = "grid-cols-[minmax(0,1fr)_28px] medium:grid-cols-[minmax(0,2fr)_100px_120px_28px]";
const WIDE = "max-medium:hidden";

/**
 * Settings > Users, under the accounts: the invitations nobody has used yet (address, role, when
 * invited or that it expired) with a ⋮ to Resend or Revoke. Not drawn when there are none.
 */
export function PendingInvitations({ invitations }: { invitations: PendingInstanceInvitation[] }) {
  const t = useTranslations("admin.users.pending");
  const st = useServerText();
  const [busy, startTransition] = useTransition();
  const [result, setResult] = useState<ActionState>(idle);
  if (!invitations.length) return null;
  const run = (act: typeof resendInvitationAction, invitationId: string) =>
    startTransition(async () => {
      const formData = new FormData();
      formData.set("invitationId", invitationId);
      setResult(await act(idle, formData));
    });
  return (
    <ConfigSection id="pending-invitations-heading" title={t("title")} description={t("description")}>
      {result.message && (
        <Alert variant={result.status === "error" ? "destructive" : "success"}>
          <AlertDescription>{st(result.message)}</AlertDescription>
        </Alert>
      )}
      <ConfigTable
        label={t("tableLabel")}
        grid={GRID}
        columns={[{ label: t("columns.email") }, { label: t("columns.role"), className: WIDE }, { label: t("columns.invited"), className: WIDE }, { label: "" }]}
      >
        {invitations.map((i) => (
          <div key={i.id} role="row" data-testid={`invitation-row-${i.email}`} className={`grid min-h-8 items-center gap-3 border-b border-border px-2 py-1 pointer-coarse:min-h-11 ${GRID}`}>
            <ConfigCell title={i.email}>{i.email}</ConfigCell>
            <ConfigCell className={`${WIDE} text-muted-foreground`}>{t("roleName", { role: i.role })}</ConfigCell>
            <ConfigCell className={`${WIDE} tabular-nums ${i.expired ? "text-destructive" : "text-muted-foreground"}`}>
              {i.expired ? t("expired") : i.invited}
            </ConfigCell>
            <span role="cell" className="flex justify-end">
              <RowMenu label={i.email}>
                <DropdownMenuItem disabled={busy} onSelect={() => run(resendInvitationAction, i.id)}>
                  <RotateCw aria-hidden />
                  {t("resend")}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => run(revokeInvitationAction, i.id)}>
                  <X aria-hidden />
                  {t("revoke")}
                </DropdownMenuItem>
              </RowMenu>
            </span>
          </div>
        ))}
      </ConfigTable>
    </ConfigSection>
  );
}
