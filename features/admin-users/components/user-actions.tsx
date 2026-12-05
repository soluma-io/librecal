"use client";

import { useActionState, useState, useTransition } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { FormField } from "@/components/form-field";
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
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { deleteUserAction, setUserDisabledAction, setUserRoleAction } from "../server/actions";

type Target = { id: string; name: string; email: string; role: "user" | "admin"; disabled: boolean };

function DeleteUserDialog({ target, open, onOpenChange }: { target: Target; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(deleteUserAction, idle);
  const inputId = `confirm-${target.id}`;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {target.name}&rsquo;s account?</AlertDialogTitle>
          <AlertDialogDescription>
            Their upcoming bookings are cancelled (invitees are notified), and their account, schedules, event types and bookings are
            deleted permanently. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form action={dispatch} className="flex flex-col gap-4">
          <input type="hidden" name="userId" value={target.id} />
          <FormField label={`Type ${target.email} to confirm`} htmlFor={inputId} error={state.fieldErrors?.confirm}>
            <Input id={inputId} name="confirm" autoComplete="off" className="h-8 rounded-md" />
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

/**
 * Row actions for one account, in the row's ⋮. The server re-checks every rule (self, last admin);
 * a refusal shows in a dialog.
 */
export function UserActions({ target, isSelf }: { target: Target; isSelf: boolean }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string>();
  const [, startTransition] = useTransition();
  if (isSelf) return <span className="text-xs text-muted-foreground">You</span>;

  const submit = (action: (prev: ActionState, f: FormData) => Promise<ActionState>, fields: Record<string, string>) =>
    startTransition(async () => {
      const data = new FormData();
      for (const [name, value] of Object.entries(fields)) data.set(name, value);
      const result = await action(idle, data);
      setError(result.status === "error" ? result.message : undefined);
    });

  return (
    <>
      <RowMenu label={target.name}>
        <DropdownMenuItem
          onSelect={() => submit(setUserRoleAction, { userId: target.id, role: target.role === "admin" ? "user" : "admin" })}
        >
          {target.role === "admin" ? "Remove admin" : "Make admin"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => submit(setUserDisabledAction, { userId: target.id, disabled: String(!target.disabled) })}>
          {target.disabled ? "Enable" : "Disable"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
          Delete…
        </DropdownMenuItem>
      </RowMenu>
      <DeleteUserDialog target={target} open={deleting} onOpenChange={setDeleting} />
      <AlertDialog open={error !== undefined} onOpenChange={() => setError(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>That did not go through</AlertDialogTitle>
            <AlertDialogDescription>{error}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-8 rounded-md">Close</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
