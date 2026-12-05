"use client";

import { Copy, Download, Inbox, Trash2 } from "lucide-react";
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
import { deleteRoutingFormAction } from "../server/actions";
import { AcceptingMenuItem } from "./accepting-switch";

/** Deletes a routing form and its responses after a confirmation (the action redirects to the list). */
function DeleteFormDialog({ formId, name, open, onOpenChange }: { formId: string; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
          <AlertDialogDescription>The form and all of its responses are deleted. Its public link stops working.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={() => startTransition(() => deleteRoutingFormAction(formId))}>
            Delete form
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const csvHref = (formId: string) => `/api/routing-forms/${formId}/responses`;

/** The form page's top bar ⋮: Download CSV, Accepting responses, Delete form. */
export function FormActionsMenu({ formId, name, accepting }: { formId: string; name: string; accepting: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <TopBarMenu>
        <DropdownMenuItem asChild>
          <a href={csvHref(formId)} download>
            <Download aria-hidden />
            Download CSV
          </a>
        </DropdownMenuItem>
        <AcceptingMenuItem formId={formId} accepting={accepting} onError={setError} />
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          <Trash2 aria-hidden />
          Delete form
        </DropdownMenuItem>
      </TopBarMenu>
      <DeleteFormDialog formId={formId} name={name} open={confirming} onOpenChange={setConfirming} />
    </>
  );
}

/** A list row's ⋮: responses, copy link, Download CSV, Delete form. */
export function FormRowMenu({ formId, name, url }: { formId: string; name: string; url: string }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <RowMenu label={name}>
        <DropdownMenuItem asChild>
          <Link href={`/routing-forms/${formId}?tab=responses`}>
            <Inbox aria-hidden />
            Responses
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
          Copy link
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={csvHref(formId)} download>
            <Download aria-hidden />
            Download CSV
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          <Trash2 aria-hidden />
          Delete form
        </DropdownMenuItem>
      </RowMenu>
      <DeleteFormDialog formId={formId} name={name} open={confirming} onOpenChange={setConfirming} />
    </>
  );
}
