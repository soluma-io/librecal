"use client";

import { Users } from "lucide-react";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import type { ActionState } from "@/lib/actions";
import { TeamForm } from "./team-form";

const FORM_ID = "new-team-form";

/** The New team sheet (TEAM-001): name and URL in the body, "Create team" in the footer (Mod+Enter). */
export function NewTeamSheet({
  action,
  appUrl,
  closeHref,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  appUrl: string;
  closeHref: string;
}) {
  return (
    <ShellSheet icon={Users} title="New team" closeHref={closeHref} footer={{ action: <SheetAction form={FORM_ID}>Create team</SheetAction> }}>
      <div className="flex flex-col gap-4">
        <p className="text-xs text-muted-foreground">Invite people by email, then share event types that book whoever is free.</p>
        <TeamForm action={action} appUrl={appUrl} submitLabel="Create team" stacked formId={FORM_ID} />
      </div>
    </ShellSheet>
  );
}
