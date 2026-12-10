"use client";

import { useTranslations } from "next-intl";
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
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/ui/spinner";
import { idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { type DomainActionState, makePrimaryDomainAction, removeDomainAction } from "../server/actions";

type Action = (prev: DomainActionState, formData: FormData) => Promise<DomainActionState>;

/** Runs a domain action for `host` from a confirmation: a refusal stays in the dialog, translated. */
function useDomainAction(action: Action, host: string, onDone: () => void) {
  const st = useServerText();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const run = (event: MouseEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const data = new FormData();
      data.set("host", host);
      const result = await action(idle, data);
      if (result.status === "error") {
        setError(st(result.message));
        return;
      }
      onDone();
    });
  };
  return { error, pending, run, reset: () => setError(undefined) };
}

type DialogProps = { host: string; open: boolean; onOpenChange: (open: boolean) => void; onDone: () => void };

/**
 * Asks before removing a custom domain. When it is the primary, says which address takes over
 * (`fallback`: the organization's own subdomain, which the service makes primary again).
 */
export function RemoveDomainDialog({ host, isPrimary, fallback, open, onOpenChange, onDone }: DialogProps & { isPrimary: boolean; fallback: string | null }) {
  const t = useTranslations("domains.remove");
  const { error, pending, run, reset } = useDomainAction(removeDomainAction, host, onDone);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title", { host })}</AlertDialogTitle>
          <AlertDialogDescription className={error ? "text-destructive" : undefined}>
            {error ?? (isPrimary && fallback ? t("bodyPrimary", { host, fallback }) : t("body", { host }))}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-8 rounded-md">{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" className="h-8 rounded-md" onClick={run} disabled={pending}>
            {pending && <Spinner />}
            {t("confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Asks before making a host the primary domain: what changes (links), and what doesn't (sign-in, on `signIn`). */
export function MakePrimaryDialog({ host, signIn, open, onOpenChange, onDone }: DialogProps & { signIn: string | null }) {
  const t = useTranslations("domains.primary");
  const { error, pending, run, reset } = useDomainAction(makePrimaryDomainAction, host, onDone);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title", { host })}</AlertDialogTitle>
          <AlertDialogDescription className={error ? "text-destructive" : undefined}>
            {error ?? (signIn && signIn !== host ? t("body", { host, signIn }) : t("bodyOwn", { host }))}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-8 rounded-md">{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction className="h-8 rounded-md" onClick={run} disabled={pending}>
            {pending && <Spinner />}
            {t("confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
