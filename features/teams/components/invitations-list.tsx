"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { ConfigCell, ConfigTable } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { RowMenu } from "@/components/overflow-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

export type PendingInvitation = { id: string; email: string; /** Already in the viewer's language and zone. */ until: string };

const GRID = "grid-cols-[minmax(0,1fr)_auto_28px] medium:grid-cols-[minmax(0,1fr)_140px_28px]";

/**
 * The team's email invitations nobody has answered yet (an admin's, under the members): the
 * address, how long it stays open, and a ⋮ that cancels it. Not drawn when there are none.
 */
export function InvitationsList({ invitations, cancel }: { invitations: PendingInvitation[]; cancel: (invitationId: string) => Promise<void> }) {
  const t = useTranslations("teamMembers.pending");
  const [busy, startTransition] = useTransition();
  if (!invitations.length) return null;
  return (
    <ConfigSection id="pending-invitations" title={t("title")} description={t("description")}>
      <ConfigTable label={t("tableLabel")} grid={GRID} columns={[{ label: t("columns.email") }, { label: t("columns.until") }, { label: "" }]}>
        {invitations.map((i) => (
          <div key={i.id} role="row" className={`grid min-h-8 items-center gap-3 border-b border-border px-2 py-1 pointer-coarse:min-h-11 ${GRID}`}>
            <ConfigCell title={i.email}>{i.email}</ConfigCell>
            <ConfigCell className="text-muted-foreground tabular-nums">{i.until}</ConfigCell>
            <span role="cell" className="flex justify-end">
              <RowMenu label={t("menuLabel", { email: i.email })}>
                <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => startTransition(() => cancel(i.id))}>
                  <X aria-hidden />
                  {t("cancel")}
                </DropdownMenuItem>
              </RowMenu>
            </span>
          </div>
        ))}
      </ConfigTable>
    </ConfigSection>
  );
}
