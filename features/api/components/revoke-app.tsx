"use client";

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
import { revokeAppAction } from "../server/actions";

/** The row's ⋮ with Disconnect: ends the app's key at once, after a confirmation. */
export function RevokeApp({ keyId, name }: { keyId: string; name: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(revokeAppAction, idle);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <RowMenu label={name}>
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          Disconnect
        </DropdownMenuItem>
      </RowMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {name}?</AlertDialogTitle>
            <AlertDialogDescription>Its key stops working at once. It can ask again on the consent page.</AlertDialogDescription>
          </AlertDialogHeader>
          <form action={action} className="flex flex-col gap-3">
            <input type="hidden" name="keyId" value={keyId} />
            {state.status === "error" && (
              <Alert variant="destructive">
                <AlertDescription>{state.message}</AlertDescription>
              </Alert>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
              <Button type="submit" disabled={pending} className="bg-destructive-soft text-destructive hover:bg-destructive-soft/80">
                {pending && <Spinner />}
                Disconnect
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
