"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { revokeAppAction } from "../server/actions";

/** The row's ⋮ with Disconnect: ends the app's key at once, after a confirmation. */
export function RevokeApp({ keyId, name }: { keyId: string; name: string }) {
  const t = useTranslations("settings.apps");
  const serverText = useServerText();
  const [state, action, pending] = useActionState<ActionState, FormData>(revokeAppAction, idle);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <RowMenu label={name}>
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          {t("disconnect")}
        </DropdownMenuItem>
      </RowMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("disconnectTitle", { name })}</AlertDialogTitle>
            <AlertDialogDescription>{t("disconnectBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <form action={action} className="flex flex-col gap-3">
            <input type="hidden" name="keyId" value={keyId} />
            {state.status === "error" && (
              <Alert variant="destructive">
                <AlertDescription>{serverText(state.message)}</AlertDescription>
              </Alert>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel type="button">{t("cancel")}</AlertDialogCancel>
              <Button type="submit" disabled={pending} className="bg-destructive-soft text-destructive hover:bg-destructive-soft/80">
                {pending && <Spinner />}
                {t("disconnect")}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
