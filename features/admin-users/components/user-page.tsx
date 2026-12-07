"use client";

import { Info, Lock, Trash2, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { ConfigActions, ConfigFieldRow, ConfigForm, DANGER_BUTTON_CLASS, ReadOnlySetting, SelectSetting } from "@/components/config-fields";
import { Initials } from "@/components/config-list";
import { ConfigPage, ConfigSection } from "@/components/config-page";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { fromActionState } from "@/lib/autosave";
import { cn } from "@/lib/cn";
import { useServerText } from "@/lib/i18n/server-text-client";
import { useAutosave } from "@/lib/use-autosave";
import { canOfferImpersonation } from "@/lib/auth/impersonation-policy";
import { StartImpersonation } from "@/features/impersonation/components/start-impersonation";
import { deleteUserAction, setUserDisabledAction, setUserRoleAction } from "../server/actions";
import { ResetTwoFactor } from "./reset-two-factor";
import { type UserTeam, UserTeamsTab } from "./user-teams-tab";

/** What the page shows of one account; dates are already written out by the server, in the page's language. */
export type UserPageData = {
  id: string; name: string; email: string; username: string | null; image: string | null;
  role: "user" | "admin"; disabled: boolean; emailVerified: boolean; twoFactorEnabled: boolean;
  impersonationConsent: "none" | "read" | "write";
  joined: string; lastActive: string | null;
};

type UserTab = "infos" | "security" | "teams";
/** 28 high; on a phone each takes the row, 44 high (the board's UserPhone). */
const ACTION_BUTTON = "h-7 font-normal max-medium:h-11 max-medium:w-full";

function fields(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

/** Delete, last and red: the account's email typed to confirm, then back to the list. */
function DeleteAccount({ user }: { user: UserPageData }) {
  const t = useTranslations("admin.user");
  const serverText = useServerText();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(deleteUserAction, idle);
  useEffect(() => {
    if (state.status === "success") router.replace("/admin/users");
  }, [state.status, router]);
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" className={cn(DANGER_BUTTON_CLASS, ACTION_BUTTON)}>
          <Trash2 aria-hidden />
          {t("deleteButton")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("deleteTitle", { name: user.name })}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("deleteDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form action={dispatch} className="flex flex-col gap-4">
          <input type="hidden" name="userId" value={user.id} />
          <FormField label={t("deleteConfirm", { email: user.email })} htmlFor="confirm-delete" error={serverText(state.fieldErrors?.confirm)}>
            <Input id="confirm-delete" name="confirm" autoComplete="off" className="h-8 rounded-md" />
          </FormField>
          {state.status === "error" && !state.fieldErrors && (
            <Alert variant="destructive">
              <AlertDescription>{serverText(state.message)}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel className="h-8 rounded-md">{t("cancel")}</AlertDialogCancel>
            <Button type="submit" disabled={pending} className="h-8 rounded-md bg-destructive-soft px-3 text-destructive hover:bg-destructive-soft/80">
              {pending && <Spinner />}
              {pending ? t("deleting") : t("deleteButton")}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Disable (asks first: it signs them out) or Enable, then Delete. A refusal shows under the buttons. */
function AdminActions({ user }: { user: UserPageData }) {
  const t = useTranslations("admin.user");
  const serverText = useServerText();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const setDisabled = (disabled: boolean) =>
    startTransition(async () => {
      const result = await setUserDisabledAction(idle, fields({ userId: user.id, disabled: String(disabled) }));
      setError(result.status === "error" ? serverText(result.message) : undefined);
    });
  return (
    <ConfigActions error={error}>
      {user.disabled ? (
        <Button type="button" variant="outline" className={ACTION_BUTTON} disabled={pending} onClick={() => setDisabled(false)}>
          {pending && <Spinner />}
          {t("enable")}
        </Button>
      ) : (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline" className={ACTION_BUTTON} disabled={pending}>
              {pending && <Spinner />}
              {t("disable")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("disableTitle", { name: user.name })}</AlertDialogTitle>
              <AlertDialogDescription>{t("disableDescription")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="h-8 rounded-md">{t("cancel")}</AlertDialogCancel>
              <AlertDialogAction className="h-8 rounded-md" onClick={() => setDisabled(true)}>{t("disable")}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {/* ADM-016: offered only where the server would allow it (it checks again). */}
      {user.impersonationConsent !== "none" && canOfferImpersonation({ self: false, target: { ...user, disabledAt: user.disabled ? new Date(0) : null } }) && (
        <StartImpersonation userId={user.id} name={user.name} consent={user.impersonationConsent} className={ACTION_BUTTON} />
      )}
      <DeleteAccount user={user} />
    </ConfigActions>
  );
}

/**
 * One account's page (rule 14): Administration / Users / <name>, the name centred, tabs Infos,
 * Security and Teams. Infos: picture, name and username, email (read only, as they are the
 * account's own), the role, Admin or Member (saved on change), then the admin actions, Delete last
 * and red. Security: two-factor and sign-in activity. Teams: the teams they are in, the ones they
 * manage marked, each opening the team. Your own account shows no role control and no actions:
 * another admin changes those, so nobody locks themselves out.
 */
export function UserPage({ user, teams, self }: { user: UserPageData; teams: readonly UserTeam[]; self: boolean }) {
  const t = useTranslations("admin");
  const tabs: ConfigTab<UserTab>[] = [
    { id: "infos", label: t("user.tabs.infos"), icon: Info },
    { id: "security", label: t("user.tabs.security"), icon: Lock },
    { id: "teams", label: t("user.tabs.teams"), icon: Users },
  ];
  const tab = useConfigTab(tabs);
  const roleName = (role: "user" | "admin") => t("users.roleName", { role });
  const form = useAutosave({ role: user.role as string }, async (values) =>
    fromActionState(await setUserRoleAction(idle, fields({ userId: user.id, role: values.role }))),
  );
  const status = user.disabled ? t("user.statusDisabled") : user.emailVerified ? t("user.statusActive") : t("user.statusUnverified");
  return (
    <ConfigPage
      crumbs={[{ label: t("crumbs.administration") }, { label: t("users.title"), href: "/admin/users" }, { label: user.name }]}
      title={user.name}
      tabs={<ConfigTabs label={user.name} tabs={tabs} current={tab} />}
    >
      {tab === "infos" ? (
        <>
          <ConfigForm form={form}>
            <ConfigSection id="picture-heading" title={t("user.pictureTitle")} description={user.image ? t("user.pictureProvider") : t("user.pictureInitials")}>
              <Initials name={user.name} image={user.image} size="picture" />
            </ConfigSection>
            <ConfigSection id="name-heading" title={t("user.nameTitle")} description={t("user.nameDescription")}>
              <ConfigFieldRow>
                <ReadOnlySetting id="name" label={t("user.nameLabel")} value={user.name} />
                <ReadOnlySetting id="username" label={t("user.usernameLabel")} value={user.username ?? t("user.notSet")} />
              </ConfigFieldRow>
            </ConfigSection>
            <ConfigSection id="email-heading" title={t("user.emailTitle")} description={user.emailVerified ? t("user.emailVerified") : t("user.emailUnverified")}>
              <ReadOnlySetting id="email" label={t("user.emailLabel")} value={user.email} hideLabel />
            </ConfigSection>
            <ConfigSection id="role-heading" title={t("user.roleTitle")} description={t("user.roleDescription")}>
              {self ? (
                <ReadOnlySetting id="role" label={t("user.roleLabel")} value={roleName("admin")} hint={t("user.roleHintSelf")} />
              ) : (
                <SelectSetting form={form} name="role" label={t("user.roleLabel")} options={[["user", roleName("user")], ["admin", roleName("admin")]]} />
              )}
            </ConfigSection>
          </ConfigForm>
          <ConfigSection
            id="admin-heading"
            title={t("user.actionsTitle")}
            description={self ? t("user.actionsSelf") : t("user.actionsOther", { status })}
          >
            {!self && <AdminActions user={user} />}
          </ConfigSection>
        </>
      ) : tab === "security" ? (
        <>
          <ConfigSection
            id="two-factor-heading"
            title={t("user.twoFactorTitle")}
            description={user.twoFactorEnabled ? t("user.twoFactorOn", { name: user.name }) : t("user.twoFactorOff", { name: user.name })}
          >
            {user.twoFactorEnabled && !self && <ResetTwoFactor userId={user.id} name={user.name} />}
          </ConfigSection>
          <ConfigSection id="sessions-heading" title={t("user.sessionsTitle")} description={t("user.sessionsDescription", { lastActive: user.lastActive ?? t("user.never"), joined: user.joined })} />
        </>
      ) : (
        <UserTeamsTab name={user.name} teams={teams} />
      )}
    </ConfigPage>
  );
}
