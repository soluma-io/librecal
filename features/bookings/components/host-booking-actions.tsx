"use client";

import { useActionState, useState } from "react";
import { TopBarMenu } from "@/components/overflow-menu";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { hostCancelAction, requestRescheduleAction } from "../server/host-actions";
import { DeclineDialog } from "./decision-form";
import { NoShowItems, type NoShowPerson } from "./no-show-controls";

type Invitee = { name: string; email: string };

/**
 * Asks the invitee to pick a new time (BKG-010). Says plainly that an email goes out and that the
 * meeting is not cancelled, and only sends after the host confirms in the dialog.
 */
function RescheduleDialog({
  bookingId,
  invitee,
  open,
  onOpenChange,
  onSent,
}: {
  bookingId: string;
  invitee: Invitee;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent: (message: string) => void;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, formData) => {
    const result = await requestRescheduleAction(prev, formData);
    if (result.status === "success") {
      onOpenChange(false);
      onSent(result.message ?? "");
    }
    return result;
  }, idle);
  const inputId = `reschedule-message-${bookingId}`;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Email {invitee.name} to pick a new time?</AlertDialogTitle>
          <AlertDialogDescription>
            {invitee.name} ({invitee.email}) will get an email asking them to choose a new date and time for this meeting, with a
            link to do it. The meeting is not cancelled: it stays booked for its current time until they pick a new one, then it
            moves and everyone gets the updated invitation.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="bookingId" value={bookingId} />
          <div className="flex flex-col gap-2">
            <Label htmlFor={inputId}>Message to {invitee.name} (optional, included in the email)</Label>
            <Input id={inputId} name="reason" maxLength={500} placeholder="e.g. Something came up on my side, sorry!" />
          </div>
          {state.status === "error" && (
            <Alert variant="destructive">
              <AlertDescription>{state.message}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Don&rsquo;t send</AlertDialogCancel>
            <Button type="submit" disabled={pending}>
              {pending && <Spinner />}
              {pending ? "Sending…" : "Send email"}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Cancelling an upcoming booking, with a reason that goes to the invitee (BKG-010). */
function CancelDialog({ bookingId, invitee, open, onOpenChange }: { bookingId: string; invitee: Invitee; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(hostCancelAction, idle);
  const inputId = `reason-${bookingId}`;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel this booking?</AlertDialogTitle>
          <AlertDialogDescription>{invitee.name} is notified by email.</AlertDialogDescription>
        </AlertDialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="bookingId" value={bookingId} />
          <div className="flex flex-col gap-2">
            <Label htmlFor={inputId}>Reason for cancelling (sent to {invitee.name})</Label>
            <Input id={inputId} name="reason" maxLength={500} />
          </div>
          {state.status === "error" && (
            <Alert variant="destructive">
              <AlertDescription>{state.message}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Back</AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending && <Spinner />}
              Cancel booking
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * The booking sheet footer's ⋮: Decline a request, Reschedule, Cancel booking and, once it is
 * over, Mark no-show. Each opens today's dialog; the dialogs live beside the menu, not in it.
 */
export function BookingMenu({
  bookingId,
  invitee,
  decline,
  reschedule,
  cancel,
  noShow,
  onSent,
}: {
  bookingId: string;
  invitee: Invitee;
  decline: boolean;
  reschedule: boolean;
  cancel: boolean;
  noShow?: { host: { noShow: boolean }; attendees: NoShowPerson[] };
  onSent: (message: string) => void;
}) {
  const [dialog, setDialog] = useState<"decline" | "reschedule" | "cancel" | null>(null);
  const close = (next: boolean) => !next && setDialog(null);
  return (
    <>
      <TopBarMenu>
        {decline && <DropdownMenuItem onSelect={() => setDialog("decline")}>Decline</DropdownMenuItem>}
        {reschedule && <DropdownMenuItem onSelect={() => setDialog("reschedule")}>Reschedule</DropdownMenuItem>}
        {cancel && (
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog("cancel")}>
            Cancel booking
          </DropdownMenuItem>
        )}
        {noShow && <NoShowItems bookingId={bookingId} host={noShow.host} attendees={noShow.attendees} />}
      </TopBarMenu>
      {decline && <DeclineDialog bookingId={bookingId} name={invitee.name} open={dialog === "decline"} onOpenChange={close} />}
      {reschedule && <RescheduleDialog bookingId={bookingId} invitee={invitee} open={dialog === "reschedule"} onOpenChange={close} onSent={onSent} />}
      {cancel && <CancelDialog bookingId={bookingId} invitee={invitee} open={dialog === "cancel"} onOpenChange={close} />}
    </>
  );
}
