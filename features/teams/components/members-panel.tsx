"use client";

import { Code2, Copy, LogOut, UserMinus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { type ReactNode, useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { RowMenu, TopBarMenu } from "@/components/overflow-menu";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type ActionState, idle } from "@/lib/actions";
import { cn } from "@/lib/cn";
import { useServerText } from "@/lib/i18n/server-text-client";
import { TEAM_ROLES, type TeamRole } from "../roles";
import { type MemberRow, MEMBER_ROW, MembersTable } from "./members-table";
import { PayloadForm } from "./payload-form";
import { RolePill } from "./team-cards";

type Invitation = { id: string; email: string; role: TeamRole; expires: string };
type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;
type FutureBookings = "reassign" | "cancel";

const INVITE_FORM_ID = "invite-form";

/** Calls a payload-form server action from a menu item; the error, if any, comes back as text. */
async function submitPayload(action: Action, payload: unknown, text: { fallback: string; server: (message: string) => string }): Promise<string | null> {
  const data = new FormData();
  data.set("payload", JSON.stringify(payload));
  const result = await action(idle, data);
  return result.status === "error" ? text.server(result.message ?? text.fallback) : null;
}

function RoleSelect({ id, value, onValueChange, className }: { id: string; value: TeamRole; onValueChange: (role: TeamRole) => void; className?: string }) {
  const t = useTranslations("teams.roleNames");
  return (
    <Select value={value} onValueChange={(v) => onValueChange(v as TeamRole)}>
      <SelectTrigger id={id} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TEAM_ROLES.map((r) => (
          <SelectItem key={r} value={r}>
            {t(r)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The Members tab (TEAM-002/003): the table, each row's ⋮ (change role, remove or leave), pending
 * invitations. An error from a menu action shows above the table, where the user is looking.
 */
export function MembersPanel({
  members,
  invitations,
  selfId,
  canManage,
  actions,
}: {
  members: MemberRow[];
  invitations: Invitation[];
  selfId: string;
  canManage: boolean;
  actions: { changeRole: Action; remove: Action; cancelInvitation: (invitationId: string) => Promise<void> };
}) {
  const t = useTranslations("teams.members");
  const st = useServerText();
  const text = { fallback: t("failed"), server: st };
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const [removing, setRemoving] = useState<MemberRow | null>(null);
  const [future, setFuture] = useState<FutureBookings>("reassign");
  const isSelf = removing?.userId === selfId;

  const run = (action: Action, payload: unknown) =>
    startTransition(async () => {
      setError(await submitPayload(action, payload, text));
    });

  const menu = (m: MemberRow): ReactNode => {
    if (!canManage) return null;
    const self = m.userId === selfId;
    return (
      <RowMenu label={m.name}>
        {TEAM_ROLES.filter((r) => r !== m.role).map((r) => (
          <DropdownMenuItem key={r} disabled={busy} onSelect={() => run(actions.changeRole, { userId: m.userId, role: r })}>
            {t("makeRole", { role: r })}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            setFuture("reassign");
            setRemoving(m);
          }}
        >
          {self ? <LogOut aria-hidden /> : <UserMinus aria-hidden />}
          {self ? t("leaveTeam") : t("removeFromTeam")}
        </DropdownMenuItem>
      </RowMenu>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <MembersTable members={members} selfId={selfId} menu={menu} />
      {canManage && invitations.length > 0 && (
        <section aria-label={t("pendingInvitations")} className="flex flex-col">
          <h2 className="flex h-8 items-center gap-1.5 text-xs font-medium text-muted-foreground">
            {t("pendingInvitations")} <span className="tabular-nums">{invitations.length}</span>
          </h2>
          <ul>
            {invitations.map((i) => (
              <li key={i.id} className={cn(MEMBER_ROW, "min-h-12 border-b border-border py-2")}>
                <span aria-hidden />
                <span className="min-w-0 truncate text-sm">
                  {i.email}
                  <span className="block text-xs text-muted-foreground">{t("pendingUntil", { date: i.expires })}</span>
                </span>
                <span>
                  <RolePill role={i.role} />
                </span>
                <span className="col-start-4 row-start-1 medium:col-start-6">
                  <RowMenu label={t("invitationFor", { email: i.email })}>
                    <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => startTransition(() => actions.cancelInvitation(i.id))}>
                      {t("cancelInvitation")}
                    </DropdownMenuItem>
                  </RowMenu>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{isSelf ? t("leaveTitle") : t("removeTitle", { name: removing?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {isSelf ? t("removeBodySelf") : t("removeBodyOther")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <RadioGroup value={future} onValueChange={(v) => setFuture(v as FutureBookings)} aria-label={t("futureBookings")}>
            <div className="flex items-center gap-2">
              <RadioGroupItem id="future-reassign" value="reassign" />
              <Label htmlFor="future-reassign">{t("reassign")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem id="future-cancel" value="cancel" />
              <Label htmlFor="future-cancel">{t("cancelThem")}</Label>
            </div>
          </RadioGroup>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => removing && run(actions.remove, { userId: removing.userId, futureBookings: future })}
            >
              {isSelf ? t("leaveTeam") : t("remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** The invite sheet (TEAM-002): email and role in the body, "Send invite" in the footer (Mod+Enter). */
export function InviteSheet({ action, closeHref }: { action: Action; closeHref: string }) {
  const t = useTranslations("teams.invite");
  const [invite, setInvite] = useState<{ email: string; role: TeamRole }>({ email: "", role: "member" });
  return (
    <ShellSheet icon={UserPlus} title={t("title")} closeHref={closeHref} footer={{ action: <SheetAction form={INVITE_FORM_ID}>{t("send")}</SheetAction> }}>
      <PayloadForm action={action} payload={invite} submitLabel={t("send")} formId={INVITE_FORM_ID} className="flex flex-col gap-4">
        {(errors) => (
          <>
            <FormField label={t("email")} htmlFor="invite-email" error={errors.email}>
              <Input id="invite-email" type="email" value={invite.email} onChange={(e) => setInvite((v) => ({ ...v, email: e.target.value }))} />
            </FormField>
            <FormField label={t("role")} htmlFor="invite-role">
              <RoleSelect id="invite-role" value={invite.role} onValueChange={(role) => setInvite((v) => ({ ...v, role }))} className="w-full" />
            </FormField>
          </>
        )}
      </PayloadForm>
    </ShellSheet>
  );
}

/**
 * The team page's top bar ⋮: Embed, Copy public link, Leave team (after a confirmation). A refusal
 * (the last owner can't leave) shows beside the menu, since the menu has closed by then.
 */
export function TeamActionsMenu({
  teamName,
  publicUrl,
  embedHref,
  selfId,
  leave,
}: {
  teamName: string;
  publicUrl: string;
  embedHref: string | null;
  selfId: string;
  leave: Action;
}) {
  const t = useTranslations("teams.menu");
  const st = useServerText();
  const tm = useTranslations("teams.members");
  const text = { fallback: tm("failed"), server: st };
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  return (
    <>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <TopBarMenu>
        {embedHref && (
          <DropdownMenuItem asChild>
            <Link href={embedHref} scroll={false}>
              <Code2 aria-hidden />
              {t("embed")}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={async () => {
            try {
              await navigator.clipboard.writeText(publicUrl);
            } catch {
              // Clipboard access denied (insecure context or permissions): nothing to confirm.
            }
          }}
        >
          <Copy aria-hidden />
          {t("copyPublicLink")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          <LogOut aria-hidden />
          {t("leaveTeam")}
        </DropdownMenuItem>
      </TopBarMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("leaveTitle", { teamName })}</AlertDialogTitle>
            <AlertDialogDescription>{t("leaveBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={() =>
                startTransition(async () => {
                  setError(await submitPayload(leave, { userId: selfId, futureBookings: "reassign" }, text));
                })
              }
            >
              {t("leaveTeam")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
