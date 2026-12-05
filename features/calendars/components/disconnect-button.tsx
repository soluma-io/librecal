"use client";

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

/** The confirmation behind a row's "Disconnect"; `note` adds to the explanation. */
export function DisconnectDialog({ credentialId, name, note, open, onOpenChange }: {
  credentialId: string; name: string; note?: string; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Disconnect {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its calendars stop blocking your slots and new bookings are no longer added to them.{note && ` ${note}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button
            type="button"
            disabled={pending}
            className="bg-destructive-soft text-destructive hover:bg-destructive-soft/80"
            onClick={() => startTransition(() => disconnectAction(credentialId))}
          >
            {pending && <Spinner />}
            Disconnect
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
