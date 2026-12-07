"use client";

import { Copy, Download, Inbox, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState, useTransition } from "react";
import { RowMenu, TopBarMenu } from "@/components/overflow-menu";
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
import { useServerText } from "@/lib/i18n/server-text-client";
import { deleteRoutingFormAction } from "../server/actions";
import { AcceptingMenuItem } from "./accepting-switch";

/** Deletes a routing form and its responses after a confirmation (the action redirects to the list). */
function DeleteFormDialog({ formId, name, open, onOpenChange }: { formId: string; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("routingForms.menu");
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("deleteTitle", { name })}</AlertDialogTitle>
          <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={() => startTransition(() => deleteRoutingFormAction(formId))}>
            {t("deleteForm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const csvHref = (formId: string) => `/api/routing-forms/${formId}/responses`;

/** The form page's top bar ⋮: Download CSV, Accepting responses, Delete form. */
export function FormActionsMenu({ formId, name, accepting }: { formId: string; name: string; accepting: boolean }) {
  const t = useTranslations("routingForms.menu");
  const serverText = useServerText();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {serverText(error)}
        </p>
      )}
      <TopBarMenu>
        <DropdownMenuItem asChild>
          <a href={csvHref(formId)} download>
            <Download aria-hidden />
            {t("downloadCsv")}
          </a>
        </DropdownMenuItem>
        <AcceptingMenuItem formId={formId} accepting={accepting} onError={setError} />
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          <Trash2 aria-hidden />
          {t("deleteForm")}
        </DropdownMenuItem>
      </TopBarMenu>
      <DeleteFormDialog formId={formId} name={name} open={confirming} onOpenChange={setConfirming} />
    </>
  );
}

/** A list row's ⋮: responses (the form's Responses tab), copy link, Download CSV, Delete form. */
export function FormRowMenu({ formId, name, url, responsesHref }: { formId: string; name: string; url: string; responsesHref: string }) {
  const t = useTranslations("routingForms.menu");
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <RowMenu label={name}>
        <DropdownMenuItem asChild>
          <Link href={responsesHref}>
            <Inbox aria-hidden />
            {t("responses")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={async () => {
            try {
              await navigator.clipboard.writeText(url);
            } catch {
              // Clipboard access denied (insecure context or permissions): nothing to confirm.
            }
          }}
        >
          <Copy aria-hidden />
          {t("copyLink")}
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={csvHref(formId)} download>
            <Download aria-hidden />
            {t("downloadCsv")}
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          <Trash2 aria-hidden />
          {t("deleteForm")}
        </DropdownMenuItem>
      </RowMenu>
      <DeleteFormDialog formId={formId} name={name} open={confirming} onOpenChange={setConfirming} />
    </>
  );
}
