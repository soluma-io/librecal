"use client";

import { Info, Lock, Trash2 } from "lucide-react";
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
import { useAutosave } from "@/lib/use-autosave";
import { deleteUserAction, setUserDisabledAction, setUserRoleAction } from "../server/actions";
import { ResetTwoFactor } from "./reset-two-factor";

/** What the page shows of one account; dates are already written out by the server. */
export type UserPageData = {
  id: string; name: string; email: string; username: string | null; image: string | null;
  role: "user" | "admin"; disabled: boolean; emailVerified: boolean; twoFactorEnabled: boolean;
  joined: string; lastActive: string | null;
};

type UserTab = "infos" | "security";
const TABS: ConfigTab<UserTab>[] = [
  { id: "infos", label: "Infos", icon: Info },
  { id: "security", label: "Security", icon: Lock },
];
/** 28 high; on a phone each takes the row, 44 high (the board's UserPhone). */
const ACTION_BUTTON = "h-7 font-normal max-medium:h-11 max-medium:w-full";

function fields(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

/** Delete, last and red: the account's email typed to confirm, then back to the list. */
function DeleteAccount({ user }: { user: UserPageData }) {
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
          Delete account
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {user.name}&rsquo;s account?</AlertDialogTitle>
          <AlertDialogDescription>
            Their upcoming bookings are cancelled (invitees are notified), and their account, schedules, event types and bookings are
            deleted permanently. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form action={dispatch} className="flex flex-col gap-4">
          <input type="hidden" name="userId" value={user.id} />
          <FormField label={`Type ${user.email} to confirm`} htmlFor="confirm-delete" error={state.fieldErrors?.confirm}>
            <Input id="confirm-delete" name="confirm" autoComplete="off" className="h-8 rounded-md" />
          </FormField>
          {state.status === "error" && !state.fieldErrors && (
            <Alert variant="destructive">
              <AlertDescription>{state.message}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel className="h-8 rounded-md">Cancel</AlertDialogCancel>
            <Button type="submit" disabled={pending} className="h-8 rounded-md bg-destructive-soft px-3 text-destructive hover:bg-destructive-soft/80">
              {pending && <Spinner />}
              {pending ? "Deleting…" : "Delete account"}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Disable (asks first: it signs them out) or Enable, then Delete. A refusal shows under the buttons. */
function AdminActions({ user }: { user: UserPageData }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const setDisabled = (disabled: boolean) =>
    startTransition(async () => {
      const result = await setUserDisabledAction(idle, fields({ userId: user.id, disabled: String(disabled) }));
      setError(result.status === "error" ? result.message : undefined);
    });
  return (
    <ConfigActions error={error}>
      {user.disabled ? (
        <Button type="button" variant="outline" className={ACTION_BUTTON} disabled={pending} onClick={() => setDisabled(false)}>
          {pending && <Spinner />}
          Enable account
        </Button>
      ) : (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline" className={ACTION_BUTTON} disabled={pending}>
              {pending && <Spinner />}
              Disable account
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Disable {user.name}&rsquo;s account?</AlertDialogTitle>
              <AlertDialogDescription>
                They are signed out everywhere and can&rsquo;t sign in or be booked until the account is enabled again.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="h-8 rounded-md">Cancel</AlertDialogCancel>
              <AlertDialogAction className="h-8 rounded-md" onClick={() => setDisabled(true)}>Disable account</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      <DeleteAccount user={user} />
    </ConfigActions>
  );
}

/**
 * One account's page (rule 14): Administration / Users / <name>, the name centred, tabs Infos and
 * Security. Infos: picture, name and username, email (read only, as they are the account's own),
 * the role (saved on change), then the admin actions, Delete last and red. Security: two-factor
 * and sign-in activity. Your own account shows no role control and no actions: another
 * administrator changes those, so nobody locks themselves out.
 */
export function UserPage({ user, self }: { user: UserPageData; self: boolean }) {
  const tab = useConfigTab(TABS);
  const form = useAutosave({ role: user.role as string }, async (values) =>
    fromActionState(await setUserRoleAction(idle, fields({ userId: user.id, role: values.role }))),
  );
  const status = user.disabled ? "disabled" : user.emailVerified ? "active" : "not verified yet";
  return (
    <ConfigPage
      crumbs={[{ label: "Administration" }, { label: "Users", href: "/admin/users" }, { label: user.name }]}
      title={user.name}
      tabs={<ConfigTabs label={user.name} tabs={TABS} current={tab} />}
    >
      {tab === "infos" ? (
        <>
          <ConfigForm form={form}>
            <ConfigSection id="picture-heading" title="Picture" description={user.image ? "From the provider they sign in with." : "Their initials; a picture comes from the provider they sign in with."}>
              <Initials name={user.name} image={user.image} size="picture" />
            </ConfigSection>
            <ConfigSection id="name-heading" title="Name" description="As it shows on booking pages and in emails. They change it in their own settings.">
              <ConfigFieldRow>
                <ReadOnlySetting id="name" label="Name" value={user.name} />
                <ReadOnlySetting id="username" label="Username" value={user.username ?? "Not set yet"} />
              </ConfigFieldRow>
            </ConfigSection>
            <ConfigSection id="email-heading" title="Email" description={`The email this account signs in with; ${user.emailVerified ? "verified" : "not verified yet"}.`}>
              <ReadOnlySetting id="email" label="Email" value={user.email} hideLabel />
            </ConfigSection>
            <ConfigSection id="role-heading" title="Role" description="An administrator can open Administration.">
              {self ? (
                <ReadOnlySetting id="role" label="Role" value="Administrator" hint="Your own role: another administrator can change it." />
              ) : (
                <SelectSetting form={form} name="role" label="Role" options={[["user", "Member"], ["admin", "Administrator"]]} />
              )}
            </ConfigSection>
          </ConfigForm>
          <ConfigSection
            id="admin-heading"
            title="Admin actions"
            description={self ? "This is your account: another administrator can disable or delete it." : `This account is ${status}. Stop it signing in, or delete it with its event types and future bookings.`}
          >
            {!self && <AdminActions user={user} />}
          </ConfigSection>
        </>
      ) : (
        <>
          <ConfigSection
            id="two-factor-heading"
            title="Two-factor sign-in"
            description={user.twoFactorEnabled ? `${user.name} has set up an authenticator app.` : `${user.name} hasn't set up two-factor sign-in.`}
          >
            {user.twoFactorEnabled && !self && <ResetTwoFactor userId={user.id} name={user.name} />}
          </ConfigSection>
          <ConfigSection id="sessions-heading" title="Sessions" description={`Last active ${user.lastActive ?? "never"}. Joined ${user.joined}. Disabling the account ends every session.`} />
        </>
      )}
    </ConfigPage>
  );
}
