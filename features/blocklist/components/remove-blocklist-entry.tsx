"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type MouseEvent, useState, useTransition } from "react";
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
import { Spinner } from "@/components/ui/spinner";
import { idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { removeBlocklistAction } from "../server/actions";

/**
 * A blocklist row's Remove (ADM-015): asks first, then removes the entry and refreshes the list.
 * A refusal stays in the dialog.
 */
export function RemoveBlocklistEntry({ id, value }: { id: string; value: string }) {
  const t = useTranslations("blocklist.remove");
  const st = useServerText();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const remove = (event: MouseEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const data = new FormData();
      data.set("id", id);
      const result = await removeBlocklistAction(idle, data);
      if (result.status === "error") {
        setError(st(result.message));
        return;
      }
      setOpen(false);
      router.refresh();
    });
  };
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setError(undefined);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-7 text-muted-foreground pointer-coarse:size-11" aria-label={t("label", { value })} disabled={pending}>
          <Trash2 aria-hidden />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title", { value })}</AlertDialogTitle>
          <AlertDialogDescription className={error ? "text-destructive" : undefined}>{error ?? t("body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-8 rounded-md">{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction className="h-8 rounded-md" onClick={remove} disabled={pending}>
            {pending && <Spinner />}
            {t("confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
