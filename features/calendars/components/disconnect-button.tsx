"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";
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
import { Spinner } from "@/components/ui/spinner";
import { disconnectAction } from "../server/actions";

/** The confirmation behind a row's "Disconnect"; calendars from the sign-in provider add that signing in will not connect them again. */
export function DisconnectDialog({ credentialId, name, viaSignIn, open, onOpenChange }: {
  credentialId: string; name: string; viaSignIn?: boolean; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("settings.disconnect");
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title", { name })}</AlertDialogTitle>
          <AlertDialogDescription>
            {viaSignIn ? t("bodySignIn") : t("body")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <Button
            type="button"
            disabled={pending}
            className="bg-destructive-soft text-destructive hover:bg-destructive-soft/80"
            onClick={() => startTransition(() => disconnectAction(credentialId))}
          >
            {pending && <Spinner />}
            {t("confirm")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
